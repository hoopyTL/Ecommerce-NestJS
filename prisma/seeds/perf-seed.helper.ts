import { PrismaClient, UserStatus } from '@prisma/client'
import { envConfig } from 'src/shared/config/env.config'
import { HashingService } from 'src/shared/services/hashing.service'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'
import { assertNonProductionEnvironment } from './dev-seed.helper'
import {
  buildPerfProductCopy,
  buildZipfCdf,
  createMulberry32,
  DEFAULT_PERF_PRNG_SEED,
  PERF_ZIPF_EXPONENTS,
  samplePerfPricePair,
  samplePerfPublishTimestamps,
  sampleZipfIndex,
} from './perf-zipf.helper'

export const PERF_EMAIL_DOMAIN = '@perf.ecommerce.local'
export const PERF_DEFAULT_PASSWORD = process.env.PERF_SEED_PASSWORD ?? 'Perf@123456'

export const PERF_BUYER_ROLE_NAME = 'PERF_BUYER'
export const PERF_SELLER_ROLE_NAME = 'PERF_SELLER'

export const PERF_SELLER_COUNT = 10
export const PERF_RBAC_BUYER_COUNT = 100
export const PERF_FLASH_BUYER_COUNT = 200
export const PERF_BRAND_COUNT = 20
export const PERF_ROOT_CATEGORY_COUNT = 4
export const PERF_CHILD_CATEGORY_COUNT = 16
export const DEFAULT_PERF_PRODUCT_COUNT = 50_000
export const PERF_CHUNK_SIZE = 2_000
export const PERF_CART_ITEMS_PER_SELLER = 6 // 6 * 10 sellers = 60 CartItems

export const PERF_CART_BUYER_EMAIL = `perf-cart-buyer${PERF_EMAIL_DOMAIN}`
export const PERF_FLASH_SALE_PRODUCT_NAME = '[PERF-FLASH-SALE] Limited Edition Console'
export const PERF_FLASH_SALE_SKU_VALUE = 'Limited'
export const PERF_FLASH_SALE_INITIAL_STOCK = 50
export const PERF_FLASH_SALE_PRICE = 1_500_000

export const PERF_BRAND_PREFIX = '[PERF] Brand '
export const PERF_ROOT_CATEGORY_PREFIX = '[PERF] Root '
export const PERF_CHILD_CATEGORY_PREFIX = '[PERF] Category '

const PERF_BUYER_PERMISSION_MODULES = ['CART', 'ORDERS', 'PAYMENT'] as const
const PERF_SELLER_PERMISSION_MODULES = ['MANAGE-PRODUCT', 'PRODUCT-TRANSLATIONS', 'MANAGE-ORDERS'] as const

const PERF_PLACEHOLDER_IMAGE = 'https://placehold.co/600x600/0f172a/f8fafc?text=Perf+SKU'
const PERF_VARIANTS = [{ value: 'Edition', options: ['Standard', 'Pro'] }]

export interface PerfSeedCliArgs {
  clean: boolean
  reset: boolean
  productCount: number
}

export interface PerfSeedOptions {
  nodeEnv?: string
  clean?: boolean
  reset?: boolean
  productCount?: number
  seed?: number
  password?: string
  now?: Date
  hashingService?: HashingService
  rbacCacheService?: Pick<RbacCacheService, 'invalidateUsers' | 'invalidateRoles' | 'onModuleDestroy'> | null
}

export interface PerfCleanSummary {
  deletedOrders: number
  deletedPayments: number
  deletedCartItems: number
  deletedProducts: number
  deletedCategories: number
  deletedBrands: number
  deletedUsers: number
  deletedRoles: number
}

export interface PerfSeedSummary {
  cleanResult: PerfCleanSummary | null
  sellersCount: number
  rbacBuyersCount: number
  flashBuyersCount: number
  brandsCount: number
  categoriesCount: number
  productsCreated: number
  skusCreated: number
  translationsCreated: number
  categoryLinksCreated: number
  cartItemsCreatedForCartBuyer: number
  flashSaleProductId: number
  flashSaleSkuId: number
  elapsedMs: number
}

const defaultHashingService = new HashingService()

export function formatPerfSellerEmail(index1Based: number): string {
  return `perf-seller-${String(index1Based).padStart(2, '0')}${PERF_EMAIL_DOMAIN}`
}

export function formatPerfRbacBuyerEmail(index1Based: number): string {
  return `perf-rbac-buyer-${String(index1Based).padStart(3, '0')}${PERF_EMAIL_DOMAIN}`
}

export function formatPerfFlashBuyerEmail(index1Based: number): string {
  return `perf-flash-buyer-${String(index1Based).padStart(3, '0')}${PERF_EMAIL_DOMAIN}`
}

export function parsePerfSeedCliArgs(argv: string[]): PerfSeedCliArgs {
  let clean = false
  let reset = false
  let productCount = DEFAULT_PERF_PRODUCT_COUNT
  const unknownArgs: string[] = []

  for (const arg of argv) {
    if (arg === '--clean') {
      clean = true
    } else if (arg === '--reset') {
      reset = true
    } else if (arg.startsWith('--products=')) {
      const raw = arg.slice('--products='.length).trim()
      const parsed = Number(raw)
      if (!Number.isInteger(parsed) || parsed < 10 || parsed > 200_000) {
        throw new Error(`Invalid --products value "${raw}". Must be an integer between 10 and 200000.`)
      }
      productCount = parsed
    } else if (arg === '--') {
      continue
    } else {
      unknownArgs.push(arg)
    }
  }

  if (unknownArgs.length > 0) {
    throw new Error(
      `Unknown CLI argument(s) for seed-perf: ${unknownArgs.join(', ')}. Supported flags: --clean, --reset, --products=<N>`,
    )
  }

  return { clean, reset, productCount }
}

async function invalidatePerfRedisCache(
  userIds: number[],
  roleIds: number[],
  injectedCache?: Pick<RbacCacheService, 'invalidateUsers' | 'invalidateRoles' | 'onModuleDestroy'> | null,
): Promise<void> {
  if (userIds.length === 0 && roleIds.length === 0) {
    return
  }

  const ownedCache = injectedCache === undefined && envConfig.REDIS_URL ? new RbacCacheService() : null
  const cache = injectedCache !== undefined ? injectedCache : ownedCache
  if (!cache) {
    return
  }

  try {
    await Promise.all([cache.invalidateUsers(userIds), cache.invalidateRoles(roleIds)])
  } finally {
    if (ownedCache) {
      await ownedCache.onModuleDestroy()
    }
  }
}

export async function cleanPerfSeedData(
  prisma: PrismaClient,
  options: Pick<PerfSeedOptions, 'nodeEnv' | 'rbacCacheService'> = {},
): Promise<PerfCleanSummary> {
  const nodeEnv = options.nodeEnv ?? envConfig.NODE_ENV
  assertNonProductionEnvironment(nodeEnv)

  const perfUsers = await prisma.user.findMany({
    where: { email: { endsWith: PERF_EMAIL_DOMAIN } },
    select: { id: true },
  })
  const perfUserIds = perfUsers.map((u) => u.id)

  const perfRoles = await prisma.role.findMany({
    where: { name: { in: [PERF_BUYER_ROLE_NAME, PERF_SELLER_ROLE_NAME] } },
    select: { id: true },
  })
  const perfRoleIds = perfRoles.map((r) => r.id)

  let deletedOrders = 0
  let deletedPayments = 0
  let deletedCartItems = 0
  let deletedProducts = 0

  if (perfUserIds.length > 0) {
    const cartDeleted = await prisma.cartItem.deleteMany({
      where: { userId: { in: perfUserIds } },
    })
    deletedCartItems = cartDeleted.count

    await prisma.refreshToken.deleteMany({ where: { userId: { in: perfUserIds } } })
    await prisma.device.deleteMany({ where: { userId: { in: perfUserIds } } })

    const perfOrders = await prisma.order.findMany({
      where: { OR: [{ userId: { in: perfUserIds } }, { shopId: { in: perfUserIds } }] },
      select: { id: true, paymentId: true },
    })
    const perfOrderIds = perfOrders.map((o) => o.id)
    const perfPaymentIds = Array.from(new Set(perfOrders.map((o) => o.paymentId)))

    if (perfOrderIds.length > 0) {
      await prisma.productSKUSnapshot.deleteMany({ where: { orderId: { in: perfOrderIds } } })
      const ordDeleted = await prisma.order.deleteMany({ where: { id: { in: perfOrderIds } } })
      deletedOrders = ordDeleted.count
    }

    if (perfPaymentIds.length > 0) {
      const payDeleted = await prisma.payment.deleteMany({ where: { id: { in: perfPaymentIds } } })
      deletedPayments = payDeleted.count
    }

    // Cascade deletes SKUs, ProductTranslations, and _CategoryToProduct rows
    const prodDeleted = await prisma.product.deleteMany({
      where: { createdById: { in: perfUserIds } },
    })
    deletedProducts = prodDeleted.count
  }

  const deletedChildCats = await prisma.category.deleteMany({
    where: { name: { startsWith: PERF_CHILD_CATEGORY_PREFIX } },
  })
  const deletedRootCats = await prisma.category.deleteMany({
    where: { name: { startsWith: PERF_ROOT_CATEGORY_PREFIX } },
  })
  const deletedCategories = deletedChildCats.count + deletedRootCats.count

  const deletedBrandsRes = await prisma.brand.deleteMany({
    where: { name: { startsWith: PERF_BRAND_PREFIX } },
  })

  let deletedUsers = 0
  if (perfUserIds.length > 0) {
    const uDeleted = await prisma.user.deleteMany({ where: { id: { in: perfUserIds } } })
    deletedUsers = uDeleted.count
  }

  let deletedRoles = 0
  if (perfRoleIds.length > 0) {
    const rDeleted = await prisma.role.deleteMany({ where: { id: { in: perfRoleIds } } })
    deletedRoles = rDeleted.count
  }

  await invalidatePerfRedisCache(perfUserIds, perfRoleIds, options.rbacCacheService)

  await prisma.$executeRawUnsafe(
    'VACUUM ANALYZE "Product", "SKU", "ProductTranslation", "_CategoryToProduct", "Brand", "Category", "User", "CartItem", "Order", "Payment", "ProductSKUSnapshot"',
  )

  return {
    deletedOrders,
    deletedPayments,
    deletedCartItems,
    deletedProducts,
    deletedCategories,
    deletedBrands: deletedBrandsRes.count,
    deletedUsers,
    deletedRoles,
  }
}

async function ensurePerfRole(
  prisma: PrismaClient,
  name: string,
  description: string,
  permissionIds: number[],
): Promise<{ id: number }> {
  const existing = await prisma.role.findFirst({
    where: { name, deletedAt: null },
    select: { id: true, permissions: { where: { deletedAt: null }, select: { id: true } } },
  })

  if (!existing) {
    return prisma.role.create({
      data: {
        name,
        description,
        isActive: true,
        permissions: { connect: permissionIds.map((id) => ({ id })) },
      },
      select: { id: true },
    })
  }

  const existingIds = new Set(existing.permissions.map((p) => p.id))
  const missingIds = permissionIds.filter((id) => !existingIds.has(id))
  if (missingIds.length > 0) {
    await prisma.role.update({
      where: { id: existing.id },
      data: { permissions: { connect: missingIds.map((id) => ({ id })) } },
    })
  }
  return { id: existing.id }
}

export async function seedPerfDataset(prisma: PrismaClient, options: PerfSeedOptions = {}): Promise<PerfSeedSummary> {
  const startedAt = Date.now()
  const nodeEnv = options.nodeEnv ?? envConfig.NODE_ENV
  const productCount = options.productCount ?? DEFAULT_PERF_PRODUCT_COUNT
  const seed = options.seed ?? DEFAULT_PERF_PRNG_SEED
  const password = options.password ?? PERF_DEFAULT_PASSWORD
  const now = options.now ?? new Date()
  const hashingService = options.hashingService ?? defaultHashingService

  assertNonProductionEnvironment(nodeEnv)

  let cleanResult: PerfCleanSummary | null = null
  if (options.reset) {
    cleanResult = await cleanPerfSeedData(prisma, { nodeEnv, rbacCacheService: options.rbacCacheService })
  }

  // Verify prerequisites: languages & synced permissions
  const [languages, permissions] = await Promise.all([
    prisma.language.findMany({ where: { id: { in: ['en', 'vi'] }, deletedAt: null }, select: { id: true } }),
    prisma.permission.findMany({
      where: {
        module: { in: [...PERF_BUYER_PERMISSION_MODULES, ...PERF_SELLER_PERMISSION_MODULES] },
        deletedAt: null,
      },
      select: { id: true, module: true },
    }),
  ])

  const langSet = new Set(languages.map((l) => l.id))
  if (!langSet.has('en') || !langSet.has('vi')) {
    throw new Error('Missing active languages (en, vi). Run "npm run prisma:seed" first.')
  }

  const buyerModSet = new Set<string>(PERF_BUYER_PERMISSION_MODULES)
  const sellerModSet = new Set<string>(PERF_SELLER_PERMISSION_MODULES)
  const buyerPermIds = permissions.filter((p) => buyerModSet.has(p.module)).map((p) => p.id)
  const sellerPermIds = permissions.filter((p) => sellerModSet.has(p.module)).map((p) => p.id)
  if (buyerPermIds.length === 0 || sellerPermIds.length === 0) {
    throw new Error('Missing synced RBAC permissions for PERF roles. Run "npm run permissions:sync" first.')
  }

  // 1. Isolated roles (never mutate system CLIENT or SELLER)
  const [perfBuyerRole, perfSellerRole] = await Promise.all([
    ensurePerfRole(prisma, PERF_BUYER_ROLE_NAME, 'Isolated benchmark buyer role', buyerPermIds),
    ensurePerfRole(prisma, PERF_SELLER_ROLE_NAME, 'Isolated benchmark seller role', sellerPermIds),
  ])

  // 2. Perf Users: 10 Sellers + 100 RBAC Buyers + 200 Flash Buyers + 1 Cart Buyer
  const hashedPassword = await hashingService.hash(password)
  const desiredUsers: Array<{ email: string; name: string; phoneNumber: string; roleId: number }> = []

  for (let i = 1; i <= PERF_SELLER_COUNT; i += 1) {
    desiredUsers.push({
      email: formatPerfSellerEmail(i),
      name: `Perf Shop ${String(i).padStart(2, '0')}`,
      phoneNumber: `0911000${String(i).padStart(3, '0')}`,
      roleId: perfSellerRole.id,
    })
  }
  for (let i = 1; i <= PERF_RBAC_BUYER_COUNT; i += 1) {
    desiredUsers.push({
      email: formatPerfRbacBuyerEmail(i),
      name: `Perf RBAC Buyer ${String(i).padStart(3, '0')}`,
      phoneNumber: `0912000${String(i).padStart(3, '0')}`,
      roleId: perfBuyerRole.id,
    })
  }
  for (let i = 1; i <= PERF_FLASH_BUYER_COUNT; i += 1) {
    desiredUsers.push({
      email: formatPerfFlashBuyerEmail(i),
      name: `Perf Flash Buyer ${String(i).padStart(3, '0')}`,
      phoneNumber: `0913000${String(i).padStart(3, '0')}`,
      roleId: perfBuyerRole.id,
    })
  }
  desiredUsers.push({
    email: PERF_CART_BUYER_EMAIL,
    name: 'Perf Multi-Shop Cart Buyer',
    phoneNumber: '0914000001',
    roleId: perfBuyerRole.id,
  })

  const existingPerfUsers = await prisma.user.findMany({
    where: { email: { endsWith: PERF_EMAIL_DOMAIN }, deletedAt: null },
    select: { id: true, email: true },
  })
  const existingEmailSet = new Set(existingPerfUsers.map((u) => u.email))
  const missingUsers = desiredUsers.filter((u) => !existingEmailSet.has(u.email))

  if (missingUsers.length > 0) {
    await prisma.user.createMany({
      data: missingUsers.map((u) => ({
        email: u.email,
        name: u.name,
        password: hashedPassword,
        phoneNumber: u.phoneNumber,
        status: UserStatus.ACTIVE,
        roleId: u.roleId,
      })),
    })
  }

  const allPerfUsers = await prisma.user.findMany({
    where: { email: { endsWith: PERF_EMAIL_DOMAIN }, deletedAt: null },
    select: { id: true, email: true },
    orderBy: { email: 'asc' },
  })
  const userIdByEmail = new Map(allPerfUsers.map((u) => [u.email, u.id]))

  const sellerIds: number[] = []
  for (let i = 1; i <= PERF_SELLER_COUNT; i += 1) {
    sellerIds.push(userIdByEmail.get(formatPerfSellerEmail(i))!)
  }
  const cartBuyerId = userIdByEmail.get(PERF_CART_BUYER_EMAIL)!

  // 3. 20 Perf Brands
  const existingBrands = await prisma.brand.findMany({
    where: { name: { startsWith: PERF_BRAND_PREFIX }, deletedAt: null },
    select: { id: true, name: true },
  })
  const brandIdByName = new Map(existingBrands.map((b) => [b.name, b.id]))
  const missingBrands: Array<{ name: string; logo: string }> = []
  for (let i = 1; i <= PERF_BRAND_COUNT; i += 1) {
    const name = `${PERF_BRAND_PREFIX}${String(i).padStart(2, '0')}`
    if (!brandIdByName.has(name)) {
      missingBrands.push({ name, logo: PERF_PLACEHOLDER_IMAGE })
    }
  }
  if (missingBrands.length > 0) {
    const createdBrands = await prisma.brand.createManyAndReturn({
      data: missingBrands,
      select: { id: true, name: true },
    })
    for (const b of createdBrands) brandIdByName.set(b.name, b.id)
  }
  const brandIds: number[] = []
  for (let i = 1; i <= PERF_BRAND_COUNT; i += 1) {
    brandIds.push(brandIdByName.get(`${PERF_BRAND_PREFIX}${String(i).padStart(2, '0')}`)!)
  }

  // 4. 4 Root + 16 Child Categories
  const existingRoots = await prisma.category.findMany({
    where: { name: { startsWith: PERF_ROOT_CATEGORY_PREFIX }, parentCategoryId: null, deletedAt: null },
    select: { id: true, name: true },
  })
  const rootIdByName = new Map(existingRoots.map((c) => [c.name, c.id]))
  const missingRoots: Array<{ name: string; logo: string; parentCategoryId: null }> = []
  for (let i = 1; i <= PERF_ROOT_CATEGORY_COUNT; i += 1) {
    const name = `${PERF_ROOT_CATEGORY_PREFIX}${String(i).padStart(2, '0')}`
    if (!rootIdByName.has(name)) {
      missingRoots.push({ name, logo: PERF_PLACEHOLDER_IMAGE, parentCategoryId: null })
    }
  }
  if (missingRoots.length > 0) {
    const createdRoots = await prisma.category.createManyAndReturn({
      data: missingRoots,
      select: { id: true, name: true },
    })
    for (const r of createdRoots) rootIdByName.set(r.name, r.id)
  }
  const rootIds: number[] = []
  for (let i = 1; i <= PERF_ROOT_CATEGORY_COUNT; i += 1) {
    rootIds.push(rootIdByName.get(`${PERF_ROOT_CATEGORY_PREFIX}${String(i).padStart(2, '0')}`)!)
  }

  const existingChildren = await prisma.category.findMany({
    where: { name: { startsWith: PERF_CHILD_CATEGORY_PREFIX }, deletedAt: null },
    select: { id: true, name: true, parentCategoryId: true },
  })
  const childByName = new Map(existingChildren.map((c) => [c.name, c]))
  const missingChildren: Array<{ name: string; logo: string; parentCategoryId: number }> = []
  for (let i = 1; i <= PERF_CHILD_CATEGORY_COUNT; i += 1) {
    const name = `${PERF_CHILD_CATEGORY_PREFIX}${String(i).padStart(2, '0')}`
    if (!childByName.has(name)) {
      const parentCategoryId = rootIds[(i - 1) % rootIds.length]
      missingChildren.push({ name, logo: PERF_PLACEHOLDER_IMAGE, parentCategoryId })
    }
  }
  if (missingChildren.length > 0) {
    const createdChildren = await prisma.category.createManyAndReturn({
      data: missingChildren,
      select: { id: true, name: true, parentCategoryId: true },
    })
    for (const c of createdChildren) childByName.set(c.name, c)
  }
  const childCategories: Array<{ id: number; parentId: number }> = []
  for (let i = 1; i <= PERF_CHILD_CATEGORY_COUNT; i += 1) {
    const c = childByName.get(`${PERF_CHILD_CATEGORY_PREFIX}${String(i).padStart(2, '0')}`)!
    childCategories.push({ id: c.id, parentId: c.parentCategoryId! })
  }

  // 5. Dedicated Flash Sale Target Product & SKU (stock = 50)
  const flashSellerId = sellerIds[0]
  let flashProduct = await prisma.product.findFirst({
    where: { name: PERF_FLASH_SALE_PRODUCT_NAME, createdById: flashSellerId, deletedAt: null },
    select: { id: true, skus: { where: { deletedAt: null }, select: { id: true } } },
  })

  if (!flashProduct) {
    const pastDate = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)
    flashProduct = await prisma.product.create({
      data: {
        name: PERF_FLASH_SALE_PRODUCT_NAME,
        publishedAt: pastDate,
        createdAt: pastDate,
        basePrice: PERF_FLASH_SALE_PRICE,
        virtualPrice: PERF_FLASH_SALE_PRICE + 500_000,
        brandId: brandIds[0],
        images: [PERF_PLACEHOLDER_IMAGE],
        variants: [{ value: 'Edition', options: [PERF_FLASH_SALE_SKU_VALUE] }],
        createdById: flashSellerId,
        updatedById: flashSellerId,
        categories: { connect: [{ id: childCategories[0].id }, { id: childCategories[0].parentId }] },
        skus: {
          create: [
            {
              value: PERF_FLASH_SALE_SKU_VALUE,
              price: PERF_FLASH_SALE_PRICE,
              stock: PERF_FLASH_SALE_INITIAL_STOCK,
              image: PERF_PLACEHOLDER_IMAGE,
              createdById: flashSellerId,
              updatedById: flashSellerId,
            },
          ],
        },
        productTranslations: {
          create: [
            {
              languageId: 'en',
              name: PERF_FLASH_SALE_PRODUCT_NAME,
              description: 'Deterministic flash sale benchmark console with finite stock.',
              createdById: flashSellerId,
              updatedById: flashSellerId,
            },
            {
              languageId: 'vi',
              name: '[PERF-FLASH-SALE] May choi game Phien ban Gioi han',
              description: 'San pham flash sale co dinh ton kho dung cho k6 oversell benchmark.',
              createdById: flashSellerId,
              updatedById: flashSellerId,
            },
          ],
        },
      },
      select: { id: true, skus: { where: { deletedAt: null }, select: { id: true } } },
    })
  }
  const flashSaleProductId = flashProduct.id
  const flashSaleSkuId = flashProduct.skus[0].id

  // 6. Chunked 50k Catalog Bulk Insert with Calibrated Zipf Skew
  const existingPerfProductCount = await prisma.product.count({
    where: {
      createdById: { in: sellerIds },
      id: { not: flashSaleProductId },
      deletedAt: null,
    },
  })

  let productsCreated = 0
  let skusCreated = 0
  let translationsCreated = 0
  let categoryLinksCreated = 0

  if (existingPerfProductCount < productCount) {
    const remainingToCreate = productCount - existingPerfProductCount
    const rng = createMulberry32(seed)
    const sellerCdf = buildZipfCdf(sellerIds.length, PERF_ZIPF_EXPONENTS.sellers)
    const categoryCdf = buildZipfCdf(childCategories.length, PERF_ZIPF_EXPONENTS.categories)
    const brandCdf = buildZipfCdf(brandIds.length, PERF_ZIPF_EXPONENTS.brands)
    const nowMs = now.getTime()

    for (let offset = 0; offset < remainingToCreate; offset += PERF_CHUNK_SIZE) {
      const batchSize = Math.min(PERF_CHUNK_SIZE, remainingToCreate - offset)
      const productBatch = new Array<{
        name: string
        publishedAt: Date | null
        basePrice: number
        virtualPrice: number
        brandId: number
        images: string[]
        variants: typeof PERF_VARIANTS
        createdById: number
        updatedById: number
        createdAt: Date
      }>(batchSize)

      const batchMeta = new Array<{
        sellerId: number
        childCatId: number
        rootCatId: number
        basePrice: number
        enName: string
        enDesc: string
        viName: string
        viDesc: string
      }>(batchSize)

      for (let i = 0; i < batchSize; i += 1) {
        const globalIndex = existingPerfProductCount + offset + i
        const sellerId = sellerIds[sampleZipfIndex(sellerCdf, rng)]
        const cat = childCategories[sampleZipfIndex(categoryCdf, rng)]
        const brandId = brandIds[sampleZipfIndex(brandCdf, rng)]
        const { basePrice, virtualPrice } = samplePerfPricePair(rng)
        const { createdAt, publishedAt } = samplePerfPublishTimestamps(nowMs, rng)
        const copy = buildPerfProductCopy(globalIndex, rng)

        productBatch[i] = {
          name: copy.name,
          publishedAt,
          basePrice,
          virtualPrice,
          brandId,
          images: [PERF_PLACEHOLDER_IMAGE],
          variants: PERF_VARIANTS,
          createdById: sellerId,
          updatedById: sellerId,
          createdAt,
        }
        batchMeta[i] = {
          sellerId,
          childCatId: cat.id,
          rootCatId: cat.parentId,
          basePrice,
          enName: copy.enName,
          enDesc: copy.enDesc,
          viName: copy.viName,
          viDesc: copy.viDesc,
        }
      }

      const insertedProducts = await prisma.product.createManyAndReturn({
        data: productBatch,
        select: { id: true },
      })

      const skuRows: Array<{
        value: string
        price: number
        stock: number
        image: string
        productId: number
        createdById: number
        updatedById: number
      }> = []
      const translationRows: Array<{
        productId: number
        languageId: string
        name: string
        description: string
        createdById: number
        updatedById: number
      }> = []
      const catAIds: number[] = []
      const catBIds: number[] = []

      for (let i = 0; i < insertedProducts.length; i += 1) {
        const productId = insertedProducts[i].id
        const meta = batchMeta[i]

        skuRows.push(
          {
            value: 'Standard',
            price: meta.basePrice,
            stock: 50,
            image: PERF_PLACEHOLDER_IMAGE,
            productId,
            createdById: meta.sellerId,
            updatedById: meta.sellerId,
          },
          {
            value: 'Pro',
            price: Math.round((meta.basePrice * 1.15) / 10_000) * 10_000,
            stock: 30,
            image: PERF_PLACEHOLDER_IMAGE,
            productId,
            createdById: meta.sellerId,
            updatedById: meta.sellerId,
          },
        )

        translationRows.push(
          {
            productId,
            languageId: 'en',
            name: meta.enName,
            description: meta.enDesc,
            createdById: meta.sellerId,
            updatedById: meta.sellerId,
          },
          {
            productId,
            languageId: 'vi',
            name: meta.viName,
            description: meta.viDesc,
            createdById: meta.sellerId,
            updatedById: meta.sellerId,
          },
        )

        catAIds.push(meta.childCatId, meta.rootCatId)
        catBIds.push(productId, productId)
      }

      await Promise.all([
        prisma.sKU.createMany({ data: skuRows }),
        prisma.productTranslation.createMany({ data: translationRows }),
        prisma.$executeRaw`
          INSERT INTO "_CategoryToProduct" ("A", "B")
          SELECT * FROM UNNEST(${catAIds}::int4[], ${catBIds}::int4[])
          ON CONFLICT ("A", "B") DO NOTHING
        `,
      ])

      productsCreated += insertedProducts.length
      skusCreated += skuRows.length
      translationsCreated += translationRows.length
      categoryLinksCreated += catAIds.length
    }
  }

  // 7. Seed ~60 CartItems across all 10 Perf Sellers for perf-cart-buyer (for CartRepo.list EXPLAIN)
  const existingCartItemsCount = await prisma.cartItem.count({ where: { userId: cartBuyerId } })
  let cartItemsCreatedForCartBuyer = 0
  if (existingCartItemsCount < PERF_SELLER_COUNT * PERF_CART_ITEMS_PER_SELLER) {
    const cartRows: Array<{ userId: number; skuId: number; quantity: number }> = []
    for (const sellerId of sellerIds) {
      const skusForSeller = await prisma.sKU.findMany({
        where: {
          createdById: sellerId,
          deletedAt: null,
          id: { not: flashSaleSkuId },
          stock: { gt: 0 },
          product: { deletedAt: null, publishedAt: { not: null, lte: now } },
        },
        select: { id: true },
        take: PERF_CART_ITEMS_PER_SELLER,
        orderBy: { id: 'asc' },
      })
      for (const sku of skusForSeller) {
        cartRows.push({ userId: cartBuyerId, skuId: sku.id, quantity: 1 })
      }
    }
    if (cartRows.length > 0) {
      const res = await prisma.cartItem.createMany({
        data: cartRows,
        skipDuplicates: true,
      })
      cartItemsCreatedForCartBuyer = res.count
    }
  }

  // 8. Refresh PostgreSQL planner statistics
  await prisma.$executeRawUnsafe(
    'ANALYZE "Product", "SKU", "ProductTranslation", "_CategoryToProduct", "Brand", "Category", "User", "CartItem"',
  )

  return {
    cleanResult,
    sellersCount: sellerIds.length,
    rbacBuyersCount: PERF_RBAC_BUYER_COUNT,
    flashBuyersCount: PERF_FLASH_BUYER_COUNT,
    brandsCount: brandIds.length,
    categoriesCount: rootIds.length + childCategories.length,
    productsCreated,
    skusCreated,
    translationsCreated,
    categoryLinksCreated,
    cartItemsCreatedForCartBuyer,
    flashSaleProductId,
    flashSaleSkuId,
    elapsedMs: Date.now() - startedAt,
  }
}
