import { PrismaClient } from '@prisma/client'
import { envConfig } from 'src/shared/config/env.config'
import { RoleName } from 'src/shared/constants/role.constant'
import { HashingService } from 'src/shared/services/hashing.service'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'
import {
  DEMO_CATALOG_FIXTURES,
  DEMO_CLIENT_PERMISSION_MODULES,
  DEMO_DEFAULT_PASSWORD,
  DEMO_SELLER_PERMISSION_MODULES,
  DemoCatalogFixtures,
} from './demo-catalog.data'
import { DEMO_ASSETS_DIR, DemoMediaStorage, normalizeAssetRelPath, syncDemoMediaAssets } from './demo-media.helper'
import { collectDemoAssetPaths, validateDemoCatalogFixtures } from './demo-seed.validator'
import { assertNonProductionEnvironment } from './dev-seed.helper'

const MS_PER_DAY = 24 * 60 * 60 * 1000
const MS_PER_MINUTE = 60 * 1000

export interface DemoSeedCliArgs {
  confirmDemo: boolean
  reset: boolean
  allowLocalFallback: boolean
  syncPasswords: boolean
}

export interface DemoSeedOptions {
  confirmDemo?: boolean
  reset?: boolean
  allowLocalFallback?: boolean
  syncPasswords?: boolean
  hasExplicitPassword?: boolean
  nodeEnv?: string
  password?: string
  now?: Date
  fixtures?: DemoCatalogFixtures
  assetsDir?: string
  s3Service?: DemoMediaStorage
  hashingService?: HashingService
  rbacCacheService?: Pick<RbacCacheService, 'invalidateRoles' | 'onModuleDestroy'> | null
}

export interface DemoResetResult {
  deletedOrders: number
  deletedPayments: number
  deletedCartItems: number
  deletedProducts: number
  deletedCategories: number
  deletedBrands: number
  deletedUsers: number
  skippedEntities: string[]
}

export interface DemoSeedSummary {
  mediaMode: 's3' | 'local'
  assetsUploaded: number
  assetsSkippedExisting: number
  resetExecuted: boolean
  resetResult: DemoResetResult | null
  clientPermissionsConnected: number
  sellerPermissionsConnected: number
  usersCreated: number
  usersSkipped: number
  passwordsUpdated: number
  brandsCreated: number
  brandsSkipped: number
  categoriesCreated: number
  categoriesSkipped: number
  productsCreated: number
  productsSkipped: number
  skusCreated: number
  translationsCreated: number
  translationsUpdated: number
  cartItemsCreated: number
  ordersCreated: number
  demoAccounts: Array<{ email: string; password: string; role: string; userId: number }>
}

const defaultHashingService = new HashingService()

export function parseDemoSeedCliArgs(argv: string[]): DemoSeedCliArgs {
  let confirmDemo = false
  let reset = false
  let allowLocalFallback = false
  let syncPasswords = false
  const unknownArgs: string[] = []

  for (const arg of argv) {
    if (arg === '--confirm-demo') {
      confirmDemo = true
    } else if (arg === '--reset') {
      reset = true
    } else if (arg === '--allow-local-fallback') {
      allowLocalFallback = true
    } else if (arg === '--sync-passwords') {
      syncPasswords = true
    } else if (arg === '--') {
      continue
    } else {
      unknownArgs.push(arg)
    }
  }

  if (unknownArgs.length > 0) {
    throw new Error(
      `Unknown CLI argument(s) for seed-demo: ${unknownArgs.join(', ')}. Supported flags: --confirm-demo, --reset, --allow-local-fallback, --sync-passwords`,
    )
  }

  return { confirmDemo, reset, allowLocalFallback, syncPasswords }
}

export function assertDemoSeedConfirmed(confirmDemo: boolean): void {
  if (!confirmDemo) {
    throw new Error(
      'Refusing to run demo seed without explicit --confirm-demo flag. Run: npm run prisma:seed:demo -- --confirm-demo',
    )
  }
}

export async function resetDemoSeedData(
  prisma: PrismaClient,
  fixtures: DemoCatalogFixtures = DEMO_CATALOG_FIXTURES,
): Promise<DemoResetResult> {
  const skippedEntities: string[] = []
  const demoEmails = fixtures.users.map((u) => u.email)
  const demoProductNames = fixtures.products.map((p) => p.name)
  const demoBrandNames = fixtures.brands.map((b) => b.name)
  const demoCategoryNames = fixtures.categories.map((c) => c.name)

  const demoUsers = await prisma.user.findMany({
    where: { email: { in: demoEmails } },
    select: { id: true, email: true },
  })
  const demoUserIds = demoUsers.map((u) => u.id)

  let deletedOrders = 0
  let deletedPayments = 0
  let deletedCartItems = 0

  if (demoUserIds.length > 0) {
    const cartDeleted = await prisma.cartItem.deleteMany({
      where: { userId: { in: demoUserIds } },
    })
    deletedCartItems = cartDeleted.count

    const demoOrders = await prisma.order.findMany({
      where: { userId: { in: demoUserIds } },
      select: { id: true, paymentId: true },
    })
    const demoOrderIds = demoOrders.map((o) => o.id)
    const demoPaymentIds = Array.from(new Set(demoOrders.map((o) => o.paymentId)))

    if (demoOrderIds.length > 0) {
      await prisma.productSKUSnapshot.deleteMany({
        where: { orderId: { in: demoOrderIds } },
      })
      const ordDeleted = await prisma.order.deleteMany({
        where: { id: { in: demoOrderIds } },
      })
      deletedOrders = ordDeleted.count
    }

    if (demoPaymentIds.length > 0) {
      const remainingLinked = await prisma.order.findMany({
        where: { paymentId: { in: demoPaymentIds } },
        select: { paymentId: true },
      })
      const stillReferenced = new Set(remainingLinked.map((r) => r.paymentId))
      const deletablePaymentIds = demoPaymentIds.filter((id) => !stillReferenced.has(id))
      if (deletablePaymentIds.length > 0) {
        const payDeleted = await prisma.payment.deleteMany({
          where: { id: { in: deletablePaymentIds } },
        })
        deletedPayments = payDeleted.count
      }
    }
  }

  let deletedProducts = 0
  if (demoUserIds.length > 0 && demoProductNames.length > 0) {
    const demoProducts = await prisma.product.findMany({
      where: { name: { in: demoProductNames }, createdById: { in: demoUserIds } },
      select: { id: true, name: true, _count: { select: { reviews: true, orders: true } } },
    })

    const deletableIds: number[] = []
    for (const p of demoProducts) {
      if (p._count.reviews > 0 || p._count.orders > 0) {
        skippedEntities.push(`Product:${p.name}#${p.id}`)
      } else {
        deletableIds.push(p.id)
      }
    }

    if (deletableIds.length > 0) {
      const deleted = await prisma.product.deleteMany({ where: { id: { in: deletableIds } } })
      deletedProducts = deleted.count
    }
  }

  let deletedCategories = 0
  if (demoCategoryNames.length > 0) {
    const cats = await prisma.category.findMany({
      where: { name: { in: demoCategoryNames } },
      select: { id: true, name: true, parentCategoryId: true, _count: { select: { products: true } } },
    })
    const children = cats.filter((c) => c.parentCategoryId !== null)
    const roots = cats.filter((c) => c.parentCategoryId === null)
    const preservedParents = new Set<number>()

    for (const child of children) {
      if (child._count.products > 0) {
        skippedEntities.push(`Category:${child.name}#${child.id}`)
        if (child.parentCategoryId !== null) preservedParents.add(child.parentCategoryId)
      } else {
        await prisma.category.delete({ where: { id: child.id } })
        deletedCategories += 1
      }
    }

    for (const root of roots) {
      const remainingChildren = await prisma.category.count({ where: { parentCategoryId: root.id } })
      if (root._count.products > 0 || remainingChildren > 0 || preservedParents.has(root.id)) {
        skippedEntities.push(`Category:${root.name}#${root.id}`)
      } else {
        await prisma.category.delete({ where: { id: root.id } })
        deletedCategories += 1
      }
    }
  }

  let deletedBrands = 0
  if (demoBrandNames.length > 0) {
    const brands = await prisma.brand.findMany({
      where: { name: { in: demoBrandNames } },
      select: { id: true, name: true, _count: { select: { products: true } } },
    })
    for (const brand of brands) {
      if (brand._count.products > 0) {
        skippedEntities.push(`Brand:${brand.name}#${brand.id}`)
      } else {
        await prisma.brand.delete({ where: { id: brand.id } })
        deletedBrands += 1
      }
    }
  }

  let deletedUsers = 0
  for (const user of demoUsers) {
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
    deletedOrders,
    deletedPayments,
    deletedCartItems,
    deletedProducts,
    deletedCategories,
    deletedBrands,
    deletedUsers,
    skippedEntities,
  }
}

export async function seedDemoCatalog(prisma: PrismaClient, options: DemoSeedOptions = {}): Promise<DemoSeedSummary> {
  const confirmDemo = options.confirmDemo ?? false
  const reset = options.reset ?? false
  const allowLocalFallback = options.allowLocalFallback ?? false
  const syncPasswords = options.syncPasswords ?? false
  const nodeEnv = options.nodeEnv ?? envConfig.NODE_ENV
  const hasExplicitPassword =
    options.hasExplicitPassword ??
    Boolean(options.password || (process.env.DEMO_SEED_PASSWORD && process.env.DEMO_SEED_PASSWORD.trim()))
  const password = options.password ?? DEMO_DEFAULT_PASSWORD
  const now = options.now ?? new Date()
  const fixtures = options.fixtures ?? DEMO_CATALOG_FIXTURES
  const assetsDir = options.assetsDir ?? DEMO_ASSETS_DIR
  const hashingService = options.hashingService ?? defaultHashingService

  assertDemoSeedConfirmed(confirmDemo)
  if (reset) {
    assertNonProductionEnvironment(nodeEnv)
  }
  if (syncPasswords && nodeEnv.trim().toLowerCase() === 'production' && !hasExplicitPassword) {
    throw new Error('Refusing to run --sync-passwords in production without explicit DEMO_SEED_PASSWORD env var.')
  }

  validateDemoCatalogFixtures(fixtures, { assetsDir, checkAssetsExist: true })

  // Sync showcase media idempotently before mutating DB
  const mediaSync = await syncDemoMediaAssets(collectDemoAssetPaths(fixtures), {
    assetsDir,
    s3Service: options.s3Service,
    allowLocalFallback,
    nodeEnv,
  })
  const resolveAssetUrl = (relPath: string): string => {
    const url = mediaSync.urlsByAssetPath.get(normalizeAssetRelPath(relPath))
    if (!url) {
      throw new Error(`Resolved URL missing for demo asset "${relPath}"`)
    }
    return url
  }

  let resetResult: DemoResetResult | null = null
  if (reset) {
    resetResult = await resetDemoSeedData(prisma, fixtures)
  }

  const [roles, languages, allDemoPermissions] = await Promise.all([
    prisma.role.findMany({
      where: {
        name: { in: [RoleName.Admin, RoleName.Client, RoleName.Seller] },
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        permissions: { where: { deletedAt: null }, select: { id: true } },
      },
    }),
    prisma.language.findMany({
      where: { id: { in: ['en', 'vi'] }, deletedAt: null },
      select: { id: true },
    }),
    prisma.permission.findMany({
      where: {
        module: { in: [...DEMO_CLIENT_PERMISSION_MODULES, ...DEMO_SELLER_PERMISSION_MODULES] },
        deletedAt: null,
      },
      select: { id: true, module: true },
    }),
  ])

  const roleByName = new Map(roles.map((r) => [r.name, r]))
  const missingRoles = [RoleName.Admin, RoleName.Client, RoleName.Seller].filter((n) => !roleByName.has(n))
  if (missingRoles.length > 0) {
    throw new Error(`Missing required active role(s): ${missingRoles.join(', ')}. Run "npm run prisma:seed" first.`)
  }
  const activeLangs = new Set(languages.map((l) => l.id))
  const missingLangs = ['en', 'vi'].filter((id) => !activeLangs.has(id))
  if (missingLangs.length > 0) {
    throw new Error(`Missing required active language(s): ${missingLangs.join(', ')}. Run "npm run prisma:seed" first.`)
  }

  const clientModules = new Set<string>(DEMO_CLIENT_PERMISSION_MODULES)
  const sellerModules = new Set<string>(DEMO_SELLER_PERMISSION_MODULES)
  const targetClientPermIds = allDemoPermissions.filter((p) => clientModules.has(p.module)).map((p) => p.id)
  const targetSellerPermIds = allDemoPermissions.filter((p) => sellerModules.has(p.module)).map((p) => p.id)

  if (targetClientPermIds.length === 0 || targetSellerPermIds.length === 0) {
    throw new Error(
      'Missing synced RBAC permissions for CLIENT/SELLER demo flows. Run "npm run permissions:sync" first.',
    )
  }

  const adminRole = roleByName.get(RoleName.Admin)!
  const clientRole = roleByName.get(RoleName.Client)!
  const sellerRole = roleByName.get(RoleName.Seller)!

  const existingClientPermIds = new Set(clientRole.permissions.map((p) => p.id))
  const missingClientPermIds = targetClientPermIds.filter((id) => !existingClientPermIds.has(id))
  const existingSellerPermIds = new Set(sellerRole.permissions.map((p) => p.id))
  const missingSellerPermIds = targetSellerPermIds.filter((id) => !existingSellerPermIds.has(id))

  const invalidatedRoleIds: number[] = []
  if (missingClientPermIds.length > 0) {
    await prisma.role.update({
      where: { id: clientRole.id },
      data: { permissions: { connect: missingClientPermIds.map((id) => ({ id })) } },
    })
    invalidatedRoleIds.push(clientRole.id)
  }
  if (missingSellerPermIds.length > 0) {
    await prisma.role.update({
      where: { id: sellerRole.id },
      data: { permissions: { connect: missingSellerPermIds.map((id) => ({ id })) } },
    })
    invalidatedRoleIds.push(sellerRole.id)
  }

  if (invalidatedRoleIds.length > 0) {
    const ownedCache = options.rbacCacheService === undefined && envConfig.REDIS_URL ? new RbacCacheService() : null
    const cacheService = options.rbacCacheService !== undefined ? options.rbacCacheService : ownedCache
    if (cacheService) {
      try {
        await cacheService.invalidateRoles(invalidatedRoleIds)
      } finally {
        if (ownedCache) {
          await ownedCache.onModuleDestroy()
        }
      }
    }
  }

  const adminActor = await prisma.user.findFirst({
    where: { roleId: adminRole.id, deletedAt: null },
    select: { id: true },
    orderBy: { id: 'asc' },
  })
  const adminActorId = adminActor?.id ?? null

  let cachedHashedPassword: string | null = null
  const getHashedPassword = async (): Promise<string> => {
    if (!cachedHashedPassword) {
      cachedHashedPassword = await hashingService.hash(password)
    }
    return cachedHashedPassword
  }

  let usersCreated = 0
  let usersSkipped = 0
  let passwordsUpdated = 0
  let brandsCreated = 0
  let brandsSkipped = 0
  let categoriesCreated = 0
  let categoriesSkipped = 0
  let productsCreated = 0
  let productsSkipped = 0
  let skusCreated = 0
  let translationsCreated = 0
  let translationsUpdated = 0
  let cartItemsCreated = 0
  let ordersCreated = 0

  const userIdByKey = new Map<string, number>()
  const demoAccounts: DemoSeedSummary['demoAccounts'] = []

  for (const userFixture of fixtures.users) {
    const role = roleByName.get(userFixture.roleName)!
    const existing = await prisma.user.findFirst({
      where: { email: userFixture.email, deletedAt: null },
      select: {
        id: true,
        password: true,
        userTranslations: {
          where: { deletedAt: null },
          select: { id: true, languageId: true, address: true, description: true },
        },
      },
    })

    let userId: number
    if (!existing) {
      const hashedPassword = await getHashedPassword()
      const created = await prisma.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: {
            email: userFixture.email,
            name: userFixture.name,
            password: hashedPassword,
            phoneNumber: userFixture.phoneNumber,
            avatar: resolveAssetUrl(userFixture.avatarAsset),
            status: userFixture.status,
            roleId: role.id,
            createdById: adminActorId,
            updatedById: adminActorId,
          },
          select: { id: true },
        })
        if (userFixture.translations.length > 0) {
          await tx.userTranslation.createMany({
            data: userFixture.translations.map((t) => ({
              userId: u.id,
              languageId: t.languageId,
              address: t.address,
              description: t.description,
              createdById: adminActorId,
              updatedById: adminActorId,
            })),
          })
        }
        return u
      })
      userId = created.id
      usersCreated += 1
      translationsCreated += userFixture.translations.length
    } else {
      userId = existing.id
      usersSkipped += 1

      if (syncPasswords) {
        const alreadyMatches = await hashingService.compare(password, existing.password)
        if (!alreadyMatches) {
          const hashedPassword = await getHashedPassword()
          await prisma.$transaction(async (tx) => {
            await tx.user.update({
              where: { id: userId },
              data: {
                password: hashedPassword,
                updatedById: adminActorId,
              },
            })
            await tx.refreshToken.deleteMany({ where: { userId } })
          })
          passwordsUpdated += 1
        }
      }

      const existingByLang = new Map(existing.userTranslations.map((t) => [t.languageId, t]))
      for (const t of userFixture.translations) {
        const existingTrans = existingByLang.get(t.languageId)
        if (!existingTrans) {
          await prisma.userTranslation.create({
            data: {
              userId,
              languageId: t.languageId,
              address: t.address,
              description: t.description,
              createdById: adminActorId,
              updatedById: adminActorId,
            },
          })
          translationsCreated += 1
        } else if (existingTrans.address !== t.address || existingTrans.description !== t.description) {
          await prisma.userTranslation.update({
            where: { id: existingTrans.id },
            data: {
              address: t.address,
              description: t.description,
              updatedById: adminActorId,
            },
          })
          translationsUpdated += 1
        }
      }
    }

    userIdByKey.set(userFixture.key, userId)
    demoAccounts.push({ email: userFixture.email, password, role: userFixture.roleName, userId })
  }

  const brandIdByKey = new Map<string, number>()
  for (const brandFixture of fixtures.brands) {
    const existing = await prisma.brand.findFirst({
      where: { name: brandFixture.name, deletedAt: null },
      select: {
        id: true,
        brandTranslations: {
          where: { deletedAt: null },
          select: { id: true, languageId: true, name: true, description: true },
        },
      },
    })
    if (!existing) {
      const created = await prisma.brand.create({
        data: {
          name: brandFixture.name,
          logo: resolveAssetUrl(brandFixture.logoAsset),
          createdById: adminActorId,
          updatedById: adminActorId,
          brandTranslations: {
            create: brandFixture.translations.map((t) => ({
              languageId: t.languageId,
              name: t.name,
              description: t.description,
              createdById: adminActorId,
              updatedById: adminActorId,
            })),
          },
        },
        select: { id: true },
      })
      brandIdByKey.set(brandFixture.key, created.id)
      brandsCreated += 1
      translationsCreated += brandFixture.translations.length
    } else {
      brandIdByKey.set(brandFixture.key, existing.id)
      brandsSkipped += 1

      const existingByLang = new Map(existing.brandTranslations.map((t) => [t.languageId, t]))
      for (const t of brandFixture.translations) {
        const existingTrans = existingByLang.get(t.languageId)
        if (!existingTrans) {
          await prisma.brandTranslation.create({
            data: {
              brandId: existing.id,
              languageId: t.languageId,
              name: t.name,
              description: t.description,
              createdById: adminActorId,
              updatedById: adminActorId,
            },
          })
          translationsCreated += 1
        } else if (existingTrans.name !== t.name || existingTrans.description !== t.description) {
          await prisma.brandTranslation.update({
            where: { id: existingTrans.id },
            data: {
              name: t.name,
              description: t.description,
              updatedById: adminActorId,
            },
          })
          translationsUpdated += 1
        }
      }
    }
  }

  const categoryIdByKey = new Map<string, number>()
  const rootCats = fixtures.categories.filter((c) => c.parentKey === null)
  const childCats = fixtures.categories.filter((c) => c.parentKey !== null)

  for (const catFixture of [...rootCats, ...childCats]) {
    const parentCategoryId = catFixture.parentKey === null ? null : (categoryIdByKey.get(catFixture.parentKey) ?? null)
    const existing = await prisma.category.findFirst({
      where: { name: catFixture.name, parentCategoryId, deletedAt: null },
      select: {
        id: true,
        categoryTranslations: {
          where: { deletedAt: null },
          select: { id: true, languageId: true, name: true, description: true },
        },
      },
    })
    if (!existing) {
      const created = await prisma.category.create({
        data: {
          name: catFixture.name,
          logo: resolveAssetUrl(catFixture.logoAsset),
          parentCategoryId,
          createdById: adminActorId,
          updatedById: adminActorId,
          categoryTranslations: {
            create: catFixture.translations.map((t) => ({
              languageId: t.languageId,
              name: t.name,
              description: t.description,
              createdById: adminActorId,
              updatedById: adminActorId,
            })),
          },
        },
        select: { id: true },
      })
      categoryIdByKey.set(catFixture.key, created.id)
      categoriesCreated += 1
      translationsCreated += catFixture.translations.length
    } else {
      categoryIdByKey.set(catFixture.key, existing.id)
      categoriesSkipped += 1

      const existingByLang = new Map(existing.categoryTranslations.map((t) => [t.languageId, t]))
      for (const t of catFixture.translations) {
        const existingTrans = existingByLang.get(t.languageId)
        if (!existingTrans) {
          await prisma.categoryTranslation.create({
            data: {
              categoryId: existing.id,
              languageId: t.languageId,
              name: t.name,
              description: t.description,
              createdById: adminActorId,
              updatedById: adminActorId,
            },
          })
          translationsCreated += 1
        } else if (existingTrans.name !== t.name || existingTrans.description !== t.description) {
          await prisma.categoryTranslation.update({
            where: { id: existingTrans.id },
            data: {
              name: t.name,
              description: t.description,
              updatedById: adminActorId,
            },
          })
          translationsUpdated += 1
        }
      }
    }
  }

  const productMetaByKey = new Map<
    string,
    {
      productId: number
      name: string
      translations: Array<{ id: number; name: string; description: string; languageId: string }>
      skusByValue: Map<string, { id: number; value: string; price: number; image: string }>
    }
  >()

  for (let idx = 0; idx < fixtures.products.length; idx += 1) {
    const prodFixture = fixtures.products[idx]
    const sellerId = userIdByKey.get(prodFixture.sellerKey)!
    const brandId = brandIdByKey.get(prodFixture.brandKey)!
    const categoryIds = prodFixture.categoryKeys.map((k) => categoryIdByKey.get(k)!)

    const existing = await prisma.product.findFirst({
      where: { name: prodFixture.name, createdById: sellerId, deletedAt: null },
      select: {
        id: true,
        name: true,
        productTranslations: {
          where: { deletedAt: null },
          select: { id: true, name: true, description: true, languageId: true },
        },
        skus: {
          where: { deletedAt: null },
          select: { id: true, value: true, price: true, image: true },
        },
      },
    })

    if (!existing) {
      const publishedAt = new Date(now.getTime() - prodFixture.publishedOffsetDays * MS_PER_DAY)
      const createdAt = new Date(now.getTime() - (fixtures.products.length - idx) * MS_PER_MINUTE)

      const created = await prisma.product.create({
        data: {
          name: prodFixture.name,
          publishedAt,
          basePrice: prodFixture.basePrice,
          virtualPrice: prodFixture.virtualPrice,
          brandId,
          images: prodFixture.imageAssets.map(resolveAssetUrl),
          variants: prodFixture.variants,
          createdById: sellerId,
          updatedById: sellerId,
          createdAt,
          categories: { connect: categoryIds.map((id) => ({ id })) },
          skus: {
            create: prodFixture.skus.map((sku) => ({
              value: sku.value,
              price: sku.price,
              stock: sku.stock,
              image: resolveAssetUrl(sku.imageAsset),
              createdById: sellerId,
              updatedById: sellerId,
            })),
          },
          productTranslations: {
            create: prodFixture.translations.map((t) => ({
              languageId: t.languageId,
              name: t.name,
              description: t.description,
              createdById: sellerId,
              updatedById: sellerId,
            })),
          },
        },
        select: {
          id: true,
          name: true,
          productTranslations: {
            where: { deletedAt: null },
            select: { id: true, name: true, description: true, languageId: true },
          },
          skus: {
            where: { deletedAt: null },
            select: { id: true, value: true, price: true, image: true },
          },
        },
      })

      productMetaByKey.set(prodFixture.key, {
        productId: created.id,
        name: created.name,
        translations: created.productTranslations,
        skusByValue: new Map(created.skus.map((s) => [s.value, s])),
      })
      productsCreated += 1
      skusCreated += created.skus.length
      translationsCreated += prodFixture.translations.length
    } else {
      const syncedByLang = new Map(existing.productTranslations.map((t) => [t.languageId, { ...t }]))
      for (const t of prodFixture.translations) {
        const existingTrans = syncedByLang.get(t.languageId)
        if (!existingTrans) {
          const createdTrans = await prisma.productTranslation.create({
            data: {
              productId: existing.id,
              languageId: t.languageId,
              name: t.name,
              description: t.description,
              createdById: sellerId,
              updatedById: sellerId,
            },
            select: { id: true, name: true, description: true, languageId: true },
          })
          syncedByLang.set(t.languageId, createdTrans)
          translationsCreated += 1
        } else if (existingTrans.name !== t.name || existingTrans.description !== t.description) {
          const updatedTrans = await prisma.productTranslation.update({
            where: { id: existingTrans.id },
            data: {
              name: t.name,
              description: t.description,
              updatedById: sellerId,
            },
            select: { id: true, name: true, description: true, languageId: true },
          })
          syncedByLang.set(t.languageId, updatedTrans)
          translationsUpdated += 1
        }
      }

      productMetaByKey.set(prodFixture.key, {
        productId: existing.id,
        name: existing.name,
        translations: Array.from(syncedByLang.values()),
        skusByValue: new Map(existing.skus.map((s) => [s.value, s])),
      })
      productsSkipped += 1
    }
  }

  // Idempotent CartItems for showcase buyer
  for (const cartFixture of fixtures.cartItems) {
    const buyerId = userIdByKey.get(cartFixture.buyerKey)!
    const productMeta = productMetaByKey.get(cartFixture.productKey)!
    const sku = productMeta.skusByValue.get(cartFixture.skuValue)
    if (!sku) continue

    const existingCart = await prisma.cartItem.findUnique({
      where: { userId_skuId: { userId: buyerId, skuId: sku.id } },
      select: { id: true },
    })
    if (!existingCart) {
      await prisma.cartItem.create({
        data: { userId: buyerId, skuId: sku.id, quantity: cartFixture.quantity },
      })
      cartItemsCreated += 1
    }
  }

  // Idempotent sample Orders for showcase buyer (only seed when buyer has 0 orders)
  const buyerOrderCounts = new Map<number, number>()
  for (const orderFixture of fixtures.orders) {
    const buyerId = userIdByKey.get(orderFixture.buyerKey)!
    let existingCount = buyerOrderCounts.get(buyerId)
    if (existingCount === undefined) {
      existingCount = await prisma.order.count({ where: { userId: buyerId, deletedAt: null } })
      buyerOrderCounts.set(buyerId, existingCount)
    }
    if (existingCount > 0) {
      continue
    }

    const sellerId = userIdByKey.get(orderFixture.sellerKey)!
    const createdAt = new Date(now.getTime() - orderFixture.createdOffsetDays * MS_PER_DAY)

    const snapshotItems = orderFixture.items.map((item) => {
      const prodMeta = productMetaByKey.get(item.productKey)!
      const sku = prodMeta.skusByValue.get(item.skuValue)!
      return {
        productName: prodMeta.name,
        skuPrice: sku.price,
        image: sku.image,
        skuValue: sku.value,
        skuId: sku.id,
        quantity: item.quantity,
        productId: prodMeta.productId,
        productTranslations: prodMeta.translations,
      }
    })
    const uniqueProductIds = Array.from(new Set(snapshotItems.map((i) => i.productId)))

    await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.create({
        data: { status: orderFixture.paymentStatus, createdAt },
        select: { id: true },
      })
      await tx.order.create({
        data: {
          userId: buyerId,
          shopId: sellerId,
          paymentId: payment.id,
          status: orderFixture.status,
          receiver: orderFixture.receiver,
          createdById: buyerId,
          updatedById: buyerId,
          createdAt,
          items: { create: snapshotItems },
          products: { connect: uniqueProductIds.map((id) => ({ id })) },
        },
      })
    })
    ordersCreated += 1
  }

  return {
    mediaMode: mediaSync.mode,
    assetsUploaded: mediaSync.uploadedCount,
    assetsSkippedExisting: mediaSync.skippedExistingCount,
    resetExecuted: reset,
    resetResult,
    clientPermissionsConnected: missingClientPermIds.length,
    sellerPermissionsConnected: missingSellerPermIds.length,
    usersCreated,
    usersSkipped,
    passwordsUpdated,
    brandsCreated,
    brandsSkipped,
    categoriesCreated,
    categoriesSkipped,
    productsCreated,
    productsSkipped,
    skusCreated,
    translationsCreated,
    translationsUpdated,
    cartItemsCreated,
    ordersCreated,
    demoAccounts,
  }
}
