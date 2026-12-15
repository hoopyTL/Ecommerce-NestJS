import { PrismaClient } from '@prisma/client'
import { envConfig } from 'src/shared/config/env.config'
import { RoleName } from 'src/shared/constants/role.constant'
import { HashingService } from 'src/shared/services/hashing.service'
import {
  DEV_CATALOG_FIXTURES,
  DEV_DEFAULT_PASSWORD,
  DevCatalogFixtures,
  DevProductPublishSpec,
  EXPECTED_SELLER_DEV_PERMISSION_COUNT,
  SELLER_DEV_PERMISSION_MODULES,
} from './dev-catalog.data'
import { validateDevCatalogFixtures } from './dev-seed.validator'

const MS_PER_DAY = 24 * 60 * 60 * 1000
const MS_PER_MINUTE = 60 * 1000

export interface DevSeedCliArgs {
  reset: boolean
}

export interface DevSeedOptions {
  nodeEnv?: string
  reset?: boolean
  password?: string
  now?: Date
  fixtures?: DevCatalogFixtures
  hashingService?: HashingService
}

export interface ScopedResetResult {
  deletedProducts: number
  deletedCategories: number
  deletedBrands: number
  deletedUsers: number
  skippedEntities: string[]
}

export interface DevSeedAccountInfo {
  key: string
  email: string
  password: string
  role: string
  status: string
  userId: number
}

export interface DevSeedSummary {
  resetExecuted: boolean
  resetResult: ScopedResetResult | null
  usersCreated: number
  usersSkipped: number
  sellerPermissionsConnected: number
  brandsCreated: number
  brandsSkipped: number
  categoriesCreated: number
  categoriesSkipped: number
  productsCreated: number
  productsSkipped: number
  skusCreated: number
  translationsCreated: number
  translationsUpdated: number
  devAccounts: DevSeedAccountInfo[]
}

const defaultHashingService = new HashingService()

export function assertNonProductionEnvironment(nodeEnv: string): void {
  if (nodeEnv.trim().toLowerCase() === 'production') {
    throw new Error('Refusing to run dev seed in production environment (NODE_ENV=production)')
  }
}

export function parseDevSeedCliArgs(argv: string[]): DevSeedCliArgs {
  let reset = false
  const unknownArgs: string[] = []

  for (const arg of argv) {
    if (arg === '--reset') {
      reset = true
    } else if (arg === '--') {
      continue
    } else {
      unknownArgs.push(arg)
    }
  }

  if (unknownArgs.length > 0) {
    throw new Error(`Unknown CLI argument(s) for seed-dev: ${unknownArgs.join(', ')}. Supported flags: --reset`)
  }

  return { reset }
}

export function resolvePublishedAt(publish: DevProductPublishSpec, now: Date): Date | null {
  if (publish.mode === 'draft') {
    return null
  }
  if (publish.mode === 'published') {
    return new Date(now.getTime() - publish.offsetDays * MS_PER_DAY)
  }
  return new Date(now.getTime() + publish.offsetDays * MS_PER_DAY)
}

export async function resetDevSeedData(
  prisma: PrismaClient,
  fixtures: DevCatalogFixtures = DEV_CATALOG_FIXTURES,
): Promise<ScopedResetResult> {
  const skippedEntities: string[] = []

  const devEmails = fixtures.users.map((user) => user.email)
  const devProductNames = fixtures.products.map((product) => product.name)
  const devBrandNames = fixtures.brands.map((brand) => brand.name)
  const devCategoryNames = fixtures.categories.map((category) => category.name)

  const devUsers = await prisma.user.findMany({
    where: { email: { in: devEmails } },
    select: { id: true, email: true },
  })
  const devUserIds = devUsers.map((user) => user.id)

  let deletedProducts = 0
  if (devUserIds.length > 0 && devProductNames.length > 0) {
    const devProducts = await prisma.product.findMany({
      where: {
        name: { in: devProductNames },
        createdById: { in: devUserIds },
      },
      select: {
        id: true,
        name: true,
        _count: { select: { reviews: true } },
      },
    })

    const deletableProductIds: number[] = []
    for (const product of devProducts) {
      if (product._count.reviews > 0) {
        skippedEntities.push(`Product:${product.name}#${product.id}`)
      } else {
        deletableProductIds.push(product.id)
      }
    }

    if (deletableProductIds.length > 0) {
      const deleted = await prisma.product.deleteMany({
        where: { id: { in: deletableProductIds } },
      })
      deletedProducts = deleted.count
    }
  }

  let deletedCategories = 0
  if (devCategoryNames.length > 0) {
    const devCategories = await prisma.category.findMany({
      where: { name: { in: devCategoryNames } },
      select: {
        id: true,
        name: true,
        parentCategoryId: true,
        _count: { select: { products: true } },
      },
    })

    const childCategories = devCategories.filter((cat) => cat.parentCategoryId !== null)
    const rootCategories = devCategories.filter((cat) => cat.parentCategoryId === null)
    const preservedParentIds = new Set<number>()

    for (const child of childCategories) {
      if (child._count.products > 0) {
        skippedEntities.push(`Category:${child.name}#${child.id}`)
        if (child.parentCategoryId !== null) {
          preservedParentIds.add(child.parentCategoryId)
        }
      } else {
        await prisma.category.delete({ where: { id: child.id } })
        deletedCategories += 1
      }
    }

    for (const root of rootCategories) {
      const remainingChildren = await prisma.category.count({
        where: { parentCategoryId: root.id },
      })
      if (root._count.products > 0 || remainingChildren > 0 || preservedParentIds.has(root.id)) {
        skippedEntities.push(`Category:${root.name}#${root.id}`)
      } else {
        await prisma.category.delete({ where: { id: root.id } })
        deletedCategories += 1
      }
    }
  }

  let deletedBrands = 0
  if (devBrandNames.length > 0) {
    const devBrands = await prisma.brand.findMany({
      where: { name: { in: devBrandNames } },
      select: {
        id: true,
        name: true,
        _count: { select: { products: true } },
      },
    })

    for (const brand of devBrands) {
      if (brand._count.products > 0) {
        skippedEntities.push(`Brand:${brand.name}#${brand.id}`)
      } else {
        await prisma.brand.delete({ where: { id: brand.id } })
        deletedBrands += 1
      }
    }
  }

  let deletedUsers = 0
  for (const user of devUsers) {
    const [productCount, orderCount, reviewCount] = await Promise.all([
      prisma.product.count({ where: { createdById: user.id } }),
      prisma.order.count({ where: { OR: [{ userId: user.id }, { shopId: user.id }] } }),
      prisma.review.count({ where: { userId: user.id } }),
    ])

    if (productCount > 0 || orderCount > 0 || reviewCount > 0) {
      skippedEntities.push(`User:${user.email}#${user.id}`)
    } else {
      await prisma.user.delete({ where: { id: user.id } })
      deletedUsers += 1
    }
  }

  return {
    deletedProducts,
    deletedCategories,
    deletedBrands,
    deletedUsers,
    skippedEntities,
  }
}

export async function seedDevCatalog(prisma: PrismaClient, options: DevSeedOptions = {}): Promise<DevSeedSummary> {
  const nodeEnv = options.nodeEnv ?? envConfig.NODE_ENV
  const reset = options.reset ?? false
  const password = options.password ?? DEV_DEFAULT_PASSWORD
  const now = options.now ?? new Date()
  const fixtures = options.fixtures ?? DEV_CATALOG_FIXTURES
  const hashingService = options.hashingService ?? defaultHashingService

  assertNonProductionEnvironment(nodeEnv)
  validateDevCatalogFixtures(fixtures)

  let resetResult: ScopedResetResult | null = null
  if (reset) {
    resetResult = await resetDevSeedData(prisma, fixtures)
  }

  // Verify system prerequisites (Roles, Languages, and synced SELLER permissions)
  const [roles, languages, sellerTargetPermissions] = await Promise.all([
    prisma.role.findMany({
      where: {
        name: { in: [RoleName.Admin, RoleName.Client, RoleName.Seller] },
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        permissions: {
          where: { deletedAt: null },
          select: { id: true },
        },
      },
    }),
    prisma.language.findMany({
      where: { id: { in: ['en', 'vi'] }, deletedAt: null },
      select: { id: true },
    }),
    prisma.permission.findMany({
      where: {
        module: { in: [...SELLER_DEV_PERMISSION_MODULES] },
        deletedAt: null,
      },
      select: { id: true },
    }),
  ])

  const roleByName = new Map(roles.map((role) => [role.name, role]))
  const missingRoles = [RoleName.Admin, RoleName.Client, RoleName.Seller].filter((name) => !roleByName.has(name))
  if (missingRoles.length > 0) {
    throw new Error(`Missing required active role(s): ${missingRoles.join(', ')}. Run "npm run prisma:seed" first.`)
  }

  const activeLanguageIds = new Set(languages.map((lang) => lang.id))
  const missingLanguages = ['en', 'vi'].filter((langId) => !activeLanguageIds.has(langId))
  if (missingLanguages.length > 0) {
    throw new Error(
      `Missing required active language(s): ${missingLanguages.join(', ')}. Run "npm run prisma:seed" first.`,
    )
  }

  if (sellerTargetPermissions.length < EXPECTED_SELLER_DEV_PERMISSION_COUNT) {
    throw new Error(
      `Missing SELLER permissions (found ${sellerTargetPermissions.length}/${EXPECTED_SELLER_DEV_PERMISSION_COUNT} for ${SELLER_DEV_PERMISSION_MODULES.join(', ')}). Run "npm run permissions:sync" first.`,
    )
  }

  const adminRole = roleByName.get(RoleName.Admin)!
  const sellerRole = roleByName.get(RoleName.Seller)!

  const adminActor = await prisma.user.findFirst({
    where: { roleId: adminRole.id, deletedAt: null },
    select: { id: true },
    orderBy: { id: 'asc' },
  })
  const adminActorId = adminActor?.id ?? null

  // Additive idempotent RBAC permission connection for SELLER role
  const existingSellerPermissionIds = new Set(sellerRole.permissions.map((perm) => perm.id))
  const missingSellerPermissionIds = sellerTargetPermissions
    .map((perm) => perm.id)
    .filter((id) => !existingSellerPermissionIds.has(id))

  if (missingSellerPermissionIds.length > 0) {
    await prisma.role.update({
      where: { id: sellerRole.id },
      data: {
        permissions: {
          connect: missingSellerPermissionIds.map((id) => ({ id })),
        },
      },
    })
  }

  let usersCreated = 0
  let usersSkipped = 0
  let brandsCreated = 0
  let brandsSkipped = 0
  let categoriesCreated = 0
  let categoriesSkipped = 0
  let productsCreated = 0
  let productsSkipped = 0
  let skusCreated = 0
  let translationsCreated = 0
  let translationsUpdated = 0

  // Hash dev password once to keep bcrypt fast across all dev accounts
  let cachedHashedPassword: string | null = null
  const getHashedPassword = async (): Promise<string> => {
    if (!cachedHashedPassword) {
      cachedHashedPassword = await hashingService.hash(password)
    }
    return cachedHashedPassword
  }

  // 1. Seed Dev Users & UserTranslations
  const userIdByKey = new Map<string, number>()
  const devAccounts: DevSeedAccountInfo[] = []

  for (const userFixture of fixtures.users) {
    const role = roleByName.get(userFixture.roleName)!
    const existingUser = await prisma.user.findFirst({
      where: { email: userFixture.email, deletedAt: null },
      select: { id: true },
    })

    let userId: number
    if (!existingUser) {
      const hashedPassword = await getHashedPassword()
      const created = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: userFixture.email,
            name: userFixture.name,
            password: hashedPassword,
            phoneNumber: userFixture.phoneNumber,
            avatar: userFixture.avatar,
            status: userFixture.status,
            roleId: role.id,
            createdById: adminActorId,
            updatedById: adminActorId,
          },
          select: { id: true },
        })

        if (userFixture.translations.length > 0) {
          await tx.userTranslation.createMany({
            data: userFixture.translations.map((translation) => ({
              userId: user.id,
              languageId: translation.languageId,
              address: translation.address,
              description: translation.description,
              createdById: adminActorId,
              updatedById: adminActorId,
            })),
          })
        }

        return user
      })
      userId = created.id
      usersCreated += 1
      translationsCreated += userFixture.translations.length
    } else {
      userId = existingUser.id
      usersSkipped += 1

      for (const translation of userFixture.translations) {
        const existingTranslation = await prisma.userTranslation.findFirst({
          where: { userId, languageId: translation.languageId, deletedAt: null },
          select: { id: true, address: true, description: true },
        })
        if (!existingTranslation) {
          await prisma.userTranslation.create({
            data: {
              userId,
              languageId: translation.languageId,
              address: translation.address,
              description: translation.description,
              createdById: adminActorId,
              updatedById: adminActorId,
            },
          })
          translationsCreated += 1
        } else if (
          existingTranslation.address !== translation.address ||
          existingTranslation.description !== translation.description
        ) {
          await prisma.userTranslation.update({
            where: { id: existingTranslation.id },
            data: {
              address: translation.address,
              description: translation.description,
              updatedById: adminActorId,
            },
          })
          translationsUpdated += 1
        }
      }
    }

    userIdByKey.set(userFixture.key, userId)
    devAccounts.push({
      key: userFixture.key,
      email: userFixture.email,
      password,
      role: userFixture.roleName,
      status: userFixture.status,
      userId,
    })
  }

  // 2. Seed Brands & BrandTranslations
  const brandIdByKey = new Map<string, number>()

  for (const brandFixture of fixtures.brands) {
    const existingBrand = await prisma.brand.findFirst({
      where: { name: brandFixture.name, deletedAt: null },
      select: { id: true },
    })

    let brandId: number
    if (!existingBrand) {
      const created = await prisma.$transaction(async (tx) => {
        return tx.brand.create({
          data: {
            name: brandFixture.name,
            logo: brandFixture.logo,
            createdById: adminActorId,
            updatedById: adminActorId,
            brandTranslations: {
              create: brandFixture.translations.map((translation) => ({
                languageId: translation.languageId,
                name: translation.name,
                description: translation.description,
                createdById: adminActorId,
                updatedById: adminActorId,
              })),
            },
          },
          select: { id: true },
        })
      })
      brandId = created.id
      brandsCreated += 1
      translationsCreated += brandFixture.translations.length
    } else {
      brandId = existingBrand.id
      brandsSkipped += 1

      for (const translation of brandFixture.translations) {
        const existingTranslation = await prisma.brandTranslation.findFirst({
          where: { brandId, languageId: translation.languageId, deletedAt: null },
          select: { id: true, name: true, description: true },
        })
        if (!existingTranslation) {
          await prisma.brandTranslation.create({
            data: {
              brandId,
              languageId: translation.languageId,
              name: translation.name,
              description: translation.description,
              createdById: adminActorId,
              updatedById: adminActorId,
            },
          })
          translationsCreated += 1
        } else if (
          existingTranslation.name !== translation.name ||
          existingTranslation.description !== translation.description
        ) {
          await prisma.brandTranslation.update({
            where: { id: existingTranslation.id },
            data: {
              name: translation.name,
              description: translation.description,
              updatedById: adminActorId,
            },
          })
          translationsUpdated += 1
        }
      }
    }

    brandIdByKey.set(brandFixture.key, brandId)
  }

  // 3. Seed Categories (2-pass: root categories first, then child categories)
  const categoryIdByKey = new Map<string, number>()
  const rootCategories = fixtures.categories.filter((cat) => cat.parentKey === null)
  const childCategories = fixtures.categories.filter((cat) => cat.parentKey !== null)

  for (const categoryFixture of [...rootCategories, ...childCategories]) {
    const parentCategoryId =
      categoryFixture.parentKey === null ? null : (categoryIdByKey.get(categoryFixture.parentKey) ?? null)

    const existingCategory = await prisma.category.findFirst({
      where: {
        name: categoryFixture.name,
        parentCategoryId,
        deletedAt: null,
      },
      select: { id: true },
    })

    let categoryId: number
    if (!existingCategory) {
      const created = await prisma.$transaction(async (tx) => {
        return tx.category.create({
          data: {
            name: categoryFixture.name,
            logo: categoryFixture.logo,
            parentCategoryId,
            createdById: adminActorId,
            updatedById: adminActorId,
            categoryTranslations: {
              create: categoryFixture.translations.map((translation) => ({
                languageId: translation.languageId,
                name: translation.name,
                description: translation.description,
                createdById: adminActorId,
                updatedById: adminActorId,
              })),
            },
          },
          select: { id: true },
        })
      })
      categoryId = created.id
      categoriesCreated += 1
      translationsCreated += categoryFixture.translations.length
    } else {
      categoryId = existingCategory.id
      categoriesSkipped += 1

      for (const translation of categoryFixture.translations) {
        const existingTranslation = await prisma.categoryTranslation.findFirst({
          where: { categoryId, languageId: translation.languageId, deletedAt: null },
          select: { id: true, name: true, description: true },
        })
        if (!existingTranslation) {
          await prisma.categoryTranslation.create({
            data: {
              categoryId,
              languageId: translation.languageId,
              name: translation.name,
              description: translation.description,
              createdById: adminActorId,
              updatedById: adminActorId,
            },
          })
          translationsCreated += 1
        } else if (
          existingTranslation.name !== translation.name ||
          existingTranslation.description !== translation.description
        ) {
          await prisma.categoryTranslation.update({
            where: { id: existingTranslation.id },
            data: {
              name: translation.name,
              description: translation.description,
              updatedById: adminActorId,
            },
          })
          translationsUpdated += 1
        }
      }
    }

    categoryIdByKey.set(categoryFixture.key, categoryId)
  }

  // 4. Seed Products, SKUs & ProductTranslations
  for (let index = 0; index < fixtures.products.length; index += 1) {
    const productFixture = fixtures.products[index]
    const sellerId = userIdByKey.get(productFixture.sellerKey)!
    const brandId = brandIdByKey.get(productFixture.brandKey)!
    const categoryIds = productFixture.categoryKeys.map((key) => categoryIdByKey.get(key)!)

    const existingProduct = await prisma.product.findFirst({
      where: {
        name: productFixture.name,
        createdById: sellerId,
        deletedAt: null,
      },
      select: { id: true },
    })

    if (!existingProduct) {
      const publishedAt = resolvePublishedAt(productFixture.publish, now)
      // Stagger createdAt in the past for deterministic orderBy=createdAt pagination
      const createdAt = new Date(now.getTime() - (fixtures.products.length - index) * MS_PER_MINUTE)

      await prisma.$transaction(async (tx) => {
        await tx.product.create({
          data: {
            name: productFixture.name,
            publishedAt,
            basePrice: productFixture.basePrice,
            virtualPrice: productFixture.virtualPrice,
            brandId,
            images: productFixture.images,
            variants: productFixture.variants,
            createdById: sellerId,
            updatedById: sellerId,
            createdAt,
            categories: {
              connect: categoryIds.map((id) => ({ id })),
            },
            skus: {
              create: productFixture.skus.map((sku) => ({
                value: sku.value,
                price: sku.price,
                stock: sku.stock,
                image: sku.image,
                createdById: sellerId,
                updatedById: sellerId,
              })),
            },
            productTranslations: {
              create: productFixture.translations.map((translation) => ({
                languageId: translation.languageId,
                name: translation.name,
                description: translation.description,
                createdById: sellerId,
                updatedById: sellerId,
              })),
            },
          },
        })
      })

      productsCreated += 1
      skusCreated += productFixture.skus.length
      translationsCreated += productFixture.translations.length
    } else {
      productsSkipped += 1

      // Do not mutate SKUs on an existing product in normal mode (preserves manual edits to variants/SKUs);
      // sync active translations with fixtures. Use --reset to recreate fixture products cleanly.
      for (const translation of productFixture.translations) {
        const existingTranslation = await prisma.productTranslation.findFirst({
          where: {
            productId: existingProduct.id,
            languageId: translation.languageId,
            deletedAt: null,
          },
          select: { id: true, name: true, description: true },
        })
        if (!existingTranslation) {
          await prisma.productTranslation.create({
            data: {
              productId: existingProduct.id,
              languageId: translation.languageId,
              name: translation.name,
              description: translation.description,
              createdById: sellerId,
              updatedById: sellerId,
            },
          })
          translationsCreated += 1
        } else if (
          existingTranslation.name !== translation.name ||
          existingTranslation.description !== translation.description
        ) {
          await prisma.productTranslation.update({
            where: { id: existingTranslation.id },
            data: {
              name: translation.name,
              description: translation.description,
              updatedById: sellerId,
            },
          })
          translationsUpdated += 1
        }
      }
    }
  }

  return {
    resetExecuted: reset,
    resetResult,
    usersCreated,
    usersSkipped,
    sellerPermissionsConnected: missingSellerPermissionIds.length,
    brandsCreated,
    brandsSkipped,
    categoriesCreated,
    categoriesSkipped,
    productsCreated,
    productsSkipped,
    skusCreated,
    translationsCreated,
    translationsUpdated,
    devAccounts,
  }
}
