import { INestApplication } from '@nestjs/common'
import { DiscoveryModule, DiscoveryService, MetadataScanner } from '@nestjs/core'
import { Test, TestingModule } from '@nestjs/testing'
import { OrderStatus, PaymentStatus, UserStatus } from '@prisma/client'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from 'src/app.module'
import { MAX_INT4, OrderValidationError } from 'src/modules/order/order.model'
import { envConfig } from 'src/shared/config/env.config'
import { RoleName } from 'src/shared/constants/role.constant'
import { HashingService } from 'src/shared/services/hashing.service'
import { PrismaService } from 'src/shared/services/prisma.service'
import { TokenService } from 'src/shared/services/token.service'
import { collectProtectedRoutes, syncPermissions } from '../scripts/sync-permissions'

interface Envelope<T> {
  statusCode: number
  message: string
  data: T
}

interface ErrorBody {
  statusCode: number
  message: string | string[]
  errors?: Array<{ field: string; message: string }>
}

interface SnapshotTranslationPayload {
  id: number
  name: string
  description: string
  languageId: string
}

interface SnapshotPayload {
  id: number
  productName: string
  skuPrice: number
  image: string
  skuValue: string
  skuId: number | null
  orderId: number | null
  quantity: number
  productId: number | null
  productTranslations: SnapshotTranslationPayload[]
  createdAt: string
}

interface OrderWithItemsPayload {
  id: number
  userId: number
  status: OrderStatus
  receiver: {
    name: string
    phone: string
    address: string
  }
  shopId: number | null
  paymentId: number
  createdById: number | null
  updatedById: number | null
  deletedById: number | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
  items: SnapshotPayload[]
}

interface OrderDetailPayload extends OrderWithItemsPayload {
  payment: {
    id: number
    status: PaymentStatus
    createdAt: string
  }
}

interface OrderListPayload {
  data: OrderWithItemsPayload[]
  totalItems: number
  page: number
  limit: number
  totalPages: number
}

interface PaymentSessionOrdersPayload {
  paymentId: number
  orders: OrderWithItemsPayload[]
}

interface CartItemPayload {
  id: number
  quantity: number
  skuId: number
  userId: number
}

interface DeleteCartPayload {
  deletedCount: number
}

const DEFAULT_RECEIVER = {
  name: 'Nguyen Van A',
  phone: '0901234567',
  address: '123 Le Loi, Quan 1, TP.HCM',
}

describe('OrderModule & ManageOrderController (e2e)', () => {
  const runId = `order_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const apiPrefix = `/${envConfig.API_PREFIX.replace(/^\/+|\/+$/g, '')}`
  const cartUrl = `${apiPrefix}/cart`
  const ordersUrl = `${apiPrefix}/orders`
  const manageOrdersUrl = `${apiPrefix}/manage-orders`

  const buyerRoleName = `__TEST_ORDER_BUYER_${runId}`
  const sellerRoleName = `__TEST_ORDER_SELLER_${runId}`
  const noPermRoleName = `__TEST_ORDER_NO_PERM_${runId}`

  const pastDate = new Date(Date.now() - 60_000)
  const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000)

  let app: INestApplication<App>
  let prismaService: PrismaService
  let hashingService: HashingService
  let tokenService: TokenService

  let sellerRoleId: number

  let adminUserId: number
  let demotedAdminUserId: number
  let sellerAId: number
  let sellerBId: number
  let sellerBlockedId: number
  let buyer1Id: number
  let buyer2Id: number
  let buyer3Id: number
  let buyer4Id: number
  let buyer5Id: number
  let noPermUserId: number

  let adminToken: string
  let demotedAdminToken: string
  let sellerAToken: string
  let sellerBToken: string
  let buyer1Token: string
  let buyer2Token: string
  let buyer3Token: string
  let buyer4Token: string
  let buyer5Token: string
  let noPermToken: string

  let brandId: number

  // Shop A catalog
  let productA1Id: number
  let skuA1Id: number
  let skuA2Id: number
  let skuDraftId: number
  let skuScheduledId: number
  let productASoftDeletedId: number
  let skuOfSoftDeletedProductId: number
  let skuSoftDeletedId: number
  let productASnapshotMutateId: number
  let skuSnap1Id: number
  let skuSnap2Id: number
  let skuRb1Id: number
  let skuRb2Id: number
  let skuCancelDeadId: number
  let skuCancelNullFkId: number
  let skuCancelLiveId: number
  let skuHotId: number
  let skuCrossAId: number
  let skuConcAId: number

  // Shop B catalog
  let skuB1Id: number
  let skuB2Id: number
  let skuCrossBId: number
  let skuConcBId: number

  // Blocked shop catalog
  let skuBlockedId: number

  const createdRoleIds: number[] = []
  const createdUserIds: number[] = []
  const createdLanguageIds: string[] = []
  const createdBrandIds: number[] = []
  const createdProductIds: number[] = []
  const createdPaymentIds: number[] = []

  const createProductWithSkus = async (params: {
    ownerId: number
    name: string
    publishedAt: Date | null
    skus: Array<{ value: string; price: number; stock: number }>
    translations?: Array<{ languageId: string; name: string; description: string; deletedAt?: Date | null }>
  }) => {
    const product = await prismaService.product.create({
      data: {
        name: params.name,
        publishedAt: params.publishedAt,
        basePrice: params.skus[0].price,
        virtualPrice: params.skus[0].price + 20_000,
        brandId,
        images: ['https://cdn.example.com/product.png'],
        variants: [{ value: 'Option', options: params.skus.map((s) => s.value) }],
        createdById: params.ownerId,
        updatedById: params.ownerId,
        skus: {
          create: params.skus.map((sku) => ({
            value: sku.value,
            price: sku.price,
            stock: sku.stock,
            image: 'https://cdn.example.com/sku.png',
            createdById: params.ownerId,
            updatedById: params.ownerId,
          })),
        },
        ...(params.translations
          ? {
              productTranslations: {
                create: params.translations.map((t) => ({
                  languageId: t.languageId,
                  name: t.name,
                  description: t.description,
                  deletedAt: t.deletedAt ?? null,
                  createdById: params.ownerId,
                  updatedById: params.ownerId,
                })),
              },
            }
          : {}),
      },
      include: {
        skus: { orderBy: { id: 'asc' } },
      },
    })

    createdProductIds.push(product.id)
    return product
  }

  const addCartItemViaApi = async (token: string, skuId: number, quantity: number): Promise<number> => {
    const res = await request(app.getHttpServer())
      .post(cartUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({ skuId, quantity })
      .expect(201)
    return (res.body as Envelope<CartItemPayload>).data.id
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    }).compile()

    app = moduleFixture.createNestApplication()
    app.setGlobalPrefix(envConfig.API_PREFIX)
    await app.init()

    prismaService = app.get(PrismaService)
    hashingService = app.get(HashingService)
    tokenService = app.get(TokenService)

    const discoveryService = app.get(DiscoveryService)
    const metadataScanner = app.get(MetadataScanner)
    const routes = collectProtectedRoutes(discoveryService, metadataScanner, envConfig.API_PREFIX)
    await syncPermissions(prismaService, routes)

    const [hashedPassword, adminRole, cartPermissions, orderPermissions, manageOrderPermissions] = await Promise.all([
      hashingService.hash('OrderTest@123'),
      prismaService.role.findFirstOrThrow({
        where: { name: RoleName.Admin, deletedAt: null },
        select: { id: true, name: true },
      }),
      prismaService.permission.findMany({
        where: { module: 'CART', deletedAt: null },
        select: { id: true },
      }),
      prismaService.permission.findMany({
        where: { module: 'ORDERS', deletedAt: null },
        select: { id: true },
      }),
      prismaService.permission.findMany({
        where: { module: 'MANAGE-ORDERS', deletedAt: null },
        select: { id: true },
      }),
    ])

    expect(cartPermissions).toHaveLength(4)
    expect(orderPermissions).toHaveLength(4)
    expect(manageOrderPermissions).toHaveLength(3)

    // Strictly isolated temp roles per runId — never mutate system CLIENT/SELLER/ADMIN roles
    const [buyerRole, sellerRole, noPermRole] = await Promise.all([
      prismaService.role.create({
        data: {
          name: buyerRoleName,
          description: 'Isolated order buyer role for e2e tests',
          isActive: true,
          permissions: {
            connect: [...cartPermissions, ...orderPermissions].map((p) => ({ id: p.id })),
          },
        },
      }),
      prismaService.role.create({
        data: {
          name: sellerRoleName,
          description: 'Isolated order seller role for e2e tests',
          isActive: true,
          permissions: {
            connect: [...cartPermissions, ...orderPermissions, ...manageOrderPermissions].map((p) => ({ id: p.id })),
          },
        },
      }),
      prismaService.role.create({
        data: {
          name: noPermRoleName,
          description: 'Isolated zero-permission role for order e2e tests',
          isActive: true,
        },
      }),
    ])

    sellerRoleId = sellerRole.id
    createdRoleIds.push(buyerRole.id, sellerRole.id, noPermRole.id)

    const [
      adminUser,
      demotedAdminUser,
      sellerA,
      sellerB,
      sellerBlocked,
      buyer1,
      buyer2,
      buyer3,
      buyer4,
      buyer5,
      noPermUser,
    ] = await Promise.all([
      prismaService.user.create({
        data: {
          email: `order-admin-${runId}@example.com`,
          name: `Order Admin ${runId}`,
          password: hashedPassword,
          phoneNumber: '0903000000',
          status: UserStatus.ACTIVE,
          roleId: adminRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `order-demoted-admin-${runId}@example.com`,
          name: `Order Demoted Admin ${runId}`,
          password: hashedPassword,
          phoneNumber: '0903000099',
          status: UserStatus.ACTIVE,
          roleId: adminRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `order-seller-a-${runId}@example.com`,
          name: `Order Shop Alpha ${runId}`,
          password: hashedPassword,
          phoneNumber: '0903000001',
          status: UserStatus.ACTIVE,
          roleId: sellerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `order-seller-b-${runId}@example.com`,
          name: `Order Shop Beta ${runId}`,
          password: hashedPassword,
          phoneNumber: '0903000002',
          status: UserStatus.ACTIVE,
          roleId: sellerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `order-seller-blocked-${runId}@example.com`,
          name: `Order Shop Blocked ${runId}`,
          password: hashedPassword,
          phoneNumber: '0903000003',
          status: UserStatus.BLOCKED,
          roleId: sellerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `order-buyer-1-${runId}@example.com`,
          name: `Order Buyer 1 ${runId}`,
          password: hashedPassword,
          phoneNumber: '0903000011',
          status: UserStatus.ACTIVE,
          roleId: buyerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `order-buyer-2-${runId}@example.com`,
          name: `Order Buyer 2 ${runId}`,
          password: hashedPassword,
          phoneNumber: '0903000012',
          status: UserStatus.ACTIVE,
          roleId: buyerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `order-buyer-3-${runId}@example.com`,
          name: `Order Buyer 3 ${runId}`,
          password: hashedPassword,
          phoneNumber: '0903000013',
          status: UserStatus.ACTIVE,
          roleId: buyerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `order-buyer-4-${runId}@example.com`,
          name: `Order Buyer 4 ${runId}`,
          password: hashedPassword,
          phoneNumber: '0903000014',
          status: UserStatus.ACTIVE,
          roleId: buyerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `order-buyer-5-${runId}@example.com`,
          name: `Order Buyer 5 ${runId}`,
          password: hashedPassword,
          phoneNumber: '0903000015',
          status: UserStatus.ACTIVE,
          roleId: buyerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `order-no-perm-${runId}@example.com`,
          name: `Order No Perm ${runId}`,
          password: hashedPassword,
          phoneNumber: '0903000020',
          status: UserStatus.ACTIVE,
          roleId: noPermRole.id,
        },
      }),
    ])

    adminUserId = adminUser.id
    demotedAdminUserId = demotedAdminUser.id
    sellerAId = sellerA.id
    sellerBId = sellerB.id
    sellerBlockedId = sellerBlocked.id
    buyer1Id = buyer1.id
    buyer2Id = buyer2.id
    buyer3Id = buyer3.id
    buyer4Id = buyer4.id
    buyer5Id = buyer5.id
    noPermUserId = noPermUser.id

    createdUserIds.push(
      adminUserId,
      demotedAdminUserId,
      sellerAId,
      sellerBId,
      sellerBlockedId,
      buyer1Id,
      buyer2Id,
      buyer3Id,
      buyer4Id,
      buyer5Id,
      noPermUserId,
    )
    ;[
      adminToken,
      demotedAdminToken,
      sellerAToken,
      sellerBToken,
      buyer1Token,
      buyer2Token,
      buyer3Token,
      buyer4Token,
      buyer5Token,
      noPermToken,
    ] = await Promise.all([
      tokenService.signAccessToken({
        userId: adminUserId,
        deviceId: 1,
        roleId: adminRole.id,
        roleName: adminRole.name,
      }),
      tokenService.signAccessToken({
        userId: demotedAdminUserId,
        deviceId: 1,
        roleId: adminRole.id,
        roleName: adminRole.name,
      }),
      tokenService.signAccessToken({
        userId: sellerAId,
        deviceId: 1,
        roleId: sellerRole.id,
        roleName: sellerRole.name,
      }),
      tokenService.signAccessToken({
        userId: sellerBId,
        deviceId: 1,
        roleId: sellerRole.id,
        roleName: sellerRole.name,
      }),
      tokenService.signAccessToken({
        userId: buyer1Id,
        deviceId: 1,
        roleId: buyerRole.id,
        roleName: buyerRole.name,
      }),
      tokenService.signAccessToken({
        userId: buyer2Id,
        deviceId: 1,
        roleId: buyerRole.id,
        roleName: buyerRole.name,
      }),
      tokenService.signAccessToken({
        userId: buyer3Id,
        deviceId: 1,
        roleId: buyerRole.id,
        roleName: buyerRole.name,
      }),
      tokenService.signAccessToken({
        userId: buyer4Id,
        deviceId: 1,
        roleId: buyerRole.id,
        roleName: buyerRole.name,
      }),
      tokenService.signAccessToken({
        userId: buyer5Id,
        deviceId: 1,
        roleId: buyerRole.id,
        roleName: buyerRole.name,
      }),
      tokenService.signAccessToken({
        userId: noPermUserId,
        deviceId: 1,
        roleId: noPermRole.id,
        roleName: noPermRole.name,
      }),
    ])

    for (const lang of [
      { id: 'vi', name: 'Vietnamese' },
      { id: 'en', name: 'English' },
      { id: 'fr', name: 'French' },
    ]) {
      const existing = await prismaService.language.findUnique({ where: { id: lang.id } })
      if (!existing) {
        await prismaService.language.create({
          data: { id: lang.id, name: lang.name, createdById: sellerAId, updatedById: sellerAId },
        })
        createdLanguageIds.push(lang.id)
      }
    }

    const brand = await prismaService.brand.create({
      data: {
        name: `Order Brand ${runId}`,
        logo: 'https://cdn.example.com/order-brand.png',
        createdById: sellerAId,
        updatedById: sellerAId,
      },
    })
    brandId = brand.id
    createdBrandIds.push(brandId)

    const [
      productA1,
      productADraft,
      productAScheduled,
      productASoftDeleted,
      productASoftDeleteSku,
      productASnapshotMutate,
      productARollback,
      productACancelDeletedSku,
      productAHot,
      productACross,
      productAConc,
      productB1,
      productBCross,
      productBConc,
      productBlocked,
    ] = await Promise.all([
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Order Shop A Jacket ${runId}`,
        publishedAt: pastDate,
        skus: [
          { value: 'Red-M', price: 150_000, stock: 20 },
          { value: 'Blue-M', price: 160_000, stock: 20 },
        ],
        translations: [
          { languageId: 'vi', name: `Ao Khoac Shop A ${runId}`, description: 'Mo ta ao khoac VI' },
          { languageId: 'en', name: `Shop A Jacket EN ${runId}`, description: 'Jacket EN description' },
          {
            languageId: 'fr',
            name: `Soft Deleted Translation ${runId}`,
            description: 'Must never appear in snapshot',
            deletedAt: pastDate,
          },
        ],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Order Shop A Draft ${runId}`,
        publishedAt: null,
        skus: [{ value: 'Draft-1', price: 100_000, stock: 10 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Order Shop A Scheduled ${runId}`,
        publishedAt: futureDate,
        skus: [{ value: 'Future-1', price: 100_000, stock: 10 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Order Shop A SoftDeleted ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'DelProd-1', price: 100_000, stock: 10 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Order Shop A SoftDeleteSku ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'DelSku-1', price: 100_000, stock: 10 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Order Snapshot Target ${runId}`,
        publishedAt: pastDate,
        skus: [
          { value: 'Snap-1', price: 200_000, stock: 10 },
          { value: 'Snap-2', price: 250_000, stock: 10 },
        ],
        translations: [
          { languageId: 'vi', name: `San pham dong bang ${runId}`, description: 'Mo ta dong bang VI' },
          { languageId: 'en', name: `Frozen Product ${runId}`, description: 'Frozen description EN' },
        ],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Order Rollback Pair ${runId}`,
        publishedAt: pastDate,
        skus: [
          { value: 'Rb-1', price: 120_000, stock: 5 },
          { value: 'Rb-2', price: 130_000, stock: 1 },
        ],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Order Cancel Deleted SKU ${runId}`,
        publishedAt: pastDate,
        skus: [
          { value: 'Cancel-Dead', price: 110_000, stock: 10 },
          { value: 'Cancel-NullFk', price: 115_000, stock: 10 },
          { value: 'Cancel-Live', price: 120_000, stock: 10 },
        ],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Order Hot FlashSale ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'Hot-1', price: 99_000, stock: 1 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Order Cross Shop A ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'Cross-A', price: 140_000, stock: 20 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Order Concurrency Shop A ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'Conc-A', price: 180_000, stock: 30 }],
      }),
      createProductWithSkus({
        ownerId: sellerBId,
        name: `Order Shop B Boots ${runId}`,
        publishedAt: pastDate,
        skus: [
          { value: 'Size-42', price: 500_000, stock: 20 },
          { value: 'Size-43', price: 550_000, stock: 20 },
        ],
        translations: [
          { languageId: 'vi', name: `Giay Shop B ${runId}`, description: 'Mo ta giay VI' },
          { languageId: 'en', name: `Shop B Boots EN ${runId}`, description: 'Boots EN desc' },
        ],
      }),
      createProductWithSkus({
        ownerId: sellerBId,
        name: `Order Cross Shop B ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'Cross-B', price: 240_000, stock: 20 }],
      }),
      createProductWithSkus({
        ownerId: sellerBId,
        name: `Order Concurrency Shop B ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'Conc-B', price: 280_000, stock: 30 }],
      }),
      createProductWithSkus({
        ownerId: sellerBlockedId,
        name: `Order Blocked Shop Item ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'Blocked-1', price: 300_000, stock: 10 }],
      }),
    ])

    productA1Id = productA1.id
    skuA1Id = productA1.skus[0].id
    skuA2Id = productA1.skus[1].id
    skuDraftId = productADraft.skus[0].id
    skuScheduledId = productAScheduled.skus[0].id
    productASoftDeletedId = productASoftDeleted.id
    skuOfSoftDeletedProductId = productASoftDeleted.skus[0].id
    skuSoftDeletedId = productASoftDeleteSku.skus[0].id
    productASnapshotMutateId = productASnapshotMutate.id
    skuSnap1Id = productASnapshotMutate.skus[0].id
    skuSnap2Id = productASnapshotMutate.skus[1].id
    skuRb1Id = productARollback.skus[0].id
    skuRb2Id = productARollback.skus[1].id
    skuCancelDeadId = productACancelDeletedSku.skus[0].id
    skuCancelNullFkId = productACancelDeletedSku.skus[1].id
    skuCancelLiveId = productACancelDeletedSku.skus[2].id
    skuHotId = productAHot.skus[0].id
    skuCrossAId = productACross.skus[0].id
    skuConcAId = productAConc.skus[0].id

    skuB1Id = productB1.skus[0].id
    skuB2Id = productB1.skus[1].id
    skuCrossBId = productBCross.skus[0].id
    skuConcBId = productBConc.skus[0].id

    skuBlockedId = productBlocked.skus[0].id
  })

  afterAll(async () => {
    // Topological cleanup respecting onDelete: NoAction on Order.user / Order.payment and SetNull on ProductSKUSnapshot.order
    if (createdUserIds.length > 0) {
      const orders = await prismaService.order.findMany({
        where: { userId: { in: createdUserIds } },
        select: { id: true, paymentId: true },
      })
      const orderIds = orders.map((o) => o.id)
      const paymentIds = Array.from(new Set([...orders.map((o) => o.paymentId), ...createdPaymentIds]))

      if (orderIds.length > 0) {
        await prismaService.productSKUSnapshot.deleteMany({
          where: { orderId: { in: orderIds } },
        })
        await prismaService.order.deleteMany({
          where: { id: { in: orderIds } },
        })
      }

      if (paymentIds.length > 0) {
        await prismaService.payment.deleteMany({
          where: { id: { in: paymentIds } },
        })
      }

      await prismaService.cartItem.deleteMany({
        where: { userId: { in: createdUserIds } },
      })
    }

    if (createdProductIds.length > 0) {
      await prismaService.product.deleteMany({
        where: { id: { in: createdProductIds } },
      })
    }
    if (createdBrandIds.length > 0) {
      await prismaService.brand.deleteMany({
        where: { id: { in: createdBrandIds } },
      })
    }
    if (createdLanguageIds.length > 0) {
      await prismaService.language.deleteMany({
        where: { id: { in: createdLanguageIds } },
      })
    }
    if (createdUserIds.length > 0) {
      await prismaService.user.deleteMany({
        where: { id: { in: createdUserIds } },
      })
    }
    if (createdRoleIds.length > 0) {
      await prismaService.role.deleteMany({
        where: { id: { in: createdRoleIds } },
      })
    }

    await app.close()
  })

  describe('Group 1: Happy path — Multi-shop checkout, buyer list/detail, Option B buyer cancel, seller lifecycle, and admin cancel', () => {
    let checkoutPaymentId: number
    let shopAOrderId: number
    let shopBOrderId: number
    let unselectedCartItemId: number

    afterAll(async () => {
      await prismaService.cartItem.deleteMany({ where: { userId: buyer1Id } })
    })

    it('checks out across 2 shops atomically (1 Payment, 2 Orders, 3 Snapshots, deduped _OrderToProduct, selective cart delete)', async () => {
      const cartA1Id = await addCartItemViaApi(buyer1Token, skuA1Id, 2)
      const cartA2Id = await addCartItemViaApi(buyer1Token, skuA2Id, 1)
      const cartB1Id = await addCartItemViaApi(buyer1Token, skuB1Id, 1)
      unselectedCartItemId = await addCartItemViaApi(buyer1Token, skuB2Id, 1)

      const res = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([
          { shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cartA1Id, cartA2Id] },
          { shopId: sellerBId, receiver: DEFAULT_RECEIVER, cartItemIds: [cartB1Id] },
        ])
        .expect(201)

      const data = (res.body as Envelope<PaymentSessionOrdersPayload>).data
      checkoutPaymentId = data.paymentId
      createdPaymentIds.push(checkoutPaymentId)

      expect(data.orders).toHaveLength(2)
      const orderA = data.orders.find((o) => o.shopId === sellerAId)!
      const orderB = data.orders.find((o) => o.shopId === sellerBId)!
      expect(orderA).toBeDefined()
      expect(orderB).toBeDefined()
      shopAOrderId = orderA.id
      shopBOrderId = orderB.id

      expect(orderA.paymentId).toBe(checkoutPaymentId)
      expect(orderB.paymentId).toBe(checkoutPaymentId)
      expect(orderA.status).toBe(OrderStatus.PENDING_PAYMENT)
      expect(orderB.status).toBe(OrderStatus.PENDING_PAYMENT)
      expect(orderA.createdById).toBe(buyer1Id)
      expect(orderB.createdById).toBe(buyer1Id)

      // Shop A order has 2 snapshots ordered by id asc, each capturing only active translations with exact 4 fields
      expect(orderA.items).toHaveLength(2)
      expect(orderA.items[0].id).toBeLessThan(orderA.items[1].id)
      const snapA1 = orderA.items.find((i) => i.skuId === skuA1Id)!
      expect(snapA1.quantity).toBe(2)
      expect(snapA1.skuPrice).toBe(150_000)
      expect(snapA1.productTranslations).toHaveLength(2)
      expect(snapA1.productTranslations.map((t) => t.languageId).sort()).toEqual(['en', 'vi'])
      expect(Object.keys(snapA1.productTranslations[0]).sort()).toEqual(['description', 'id', 'languageId', 'name'])

      expect(orderB.items).toHaveLength(1)
      expect(orderB.items[0].skuId).toBe(skuB1Id)

      // DB invariants: 1 Payment PENDING, deduped _OrderToProduct on Shop A, decremented stock, untouched skuB2 cart item
      const [payment, orderAWithProducts, skus, remainingCart] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: checkoutPaymentId } }),
        prismaService.order.findUniqueOrThrow({
          where: { id: shopAOrderId },
          include: { products: { select: { id: true } } },
        }),
        prismaService.sKU.findMany({
          where: { id: { in: [skuA1Id, skuA2Id, skuB1Id, skuB2Id] } },
          select: { id: true, stock: true },
        }),
        prismaService.cartItem.findMany({ where: { userId: buyer1Id } }),
      ])

      expect(payment.status).toBe(PaymentStatus.PENDING)
      expect(orderAWithProducts.products).toEqual([{ id: productA1Id }])

      const stockById = new Map(skus.map((s) => [s.id, s.stock]))
      expect(stockById.get(skuA1Id)).toBe(18)
      expect(stockById.get(skuA2Id)).toBe(19)
      expect(stockById.get(skuB1Id)).toBe(19)
      expect(stockById.get(skuB2Id)).toBe(20)

      expect(remainingCart).toHaveLength(1)
      expect(remainingCart[0].id).toBe(unselectedCartItemId)
      expect(remainingCart[0].skuId).toBe(skuB2Id)
    })

    it('lists buyer orders with status & ?lang=vi compatibility and returns order detail with payment summary', async () => {
      const listRes = await request(app.getHttpServer())
        .get(`${ordersUrl}?page=1&limit=10&status=PENDING_PAYMENT&lang=vi`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)

      const listData = (listRes.body as Envelope<OrderListPayload>).data
      expect(listData.totalItems).toBe(2)
      expect(listData.totalPages).toBe(1)
      expect(listData.data.map((o) => o.id)).toContain(shopAOrderId)
      expect(listData.data.map((o) => o.id)).toContain(shopBOrderId)

      const detailRes = await request(app.getHttpServer())
        .get(`${ordersUrl}/${shopAOrderId}`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)

      const detail = (detailRes.body as Envelope<OrderDetailPayload>).data
      expect(detail.id).toBe(shopAOrderId)
      expect(detail.items).toHaveLength(2)
      expect(detail.payment.id).toBe(checkoutPaymentId)
      expect(detail.payment.status).toBe(PaymentStatus.PENDING)
      expect(detail.payment.createdAt).toBeDefined()
    })

    it('cancels the entire payment session under Option B on PUT /orders/:orderId/cancel and restores all SKU stocks', async () => {
      const cancelRes = await request(app.getHttpServer())
        .put(`${ordersUrl}/${shopAOrderId}/cancel`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)

      const cancelled = (cancelRes.body as Envelope<PaymentSessionOrdersPayload>).data
      expect(cancelled.paymentId).toBe(checkoutPaymentId)
      expect(cancelled.orders).toHaveLength(2)
      expect(cancelled.orders.map((o) => o.id).sort((a, b) => a - b)).toEqual(
        [shopAOrderId, shopBOrderId].sort((a, b) => a - b),
      )
      for (const order of cancelled.orders) {
        expect(order.status).toBe(OrderStatus.CANCELLED)
        expect(order.updatedById).toBe(buyer1Id)
      }

      const [payment, skus] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: checkoutPaymentId } }),
        prismaService.sKU.findMany({
          where: { id: { in: [skuA1Id, skuA2Id, skuB1Id] } },
          select: { id: true, stock: true },
        }),
      ])
      expect(payment.status).toBe(PaymentStatus.FAILED)
      const stockById = new Map(skus.map((s) => [s.id, s.stock]))
      expect(stockById.get(skuA1Id)).toBe(20)
      expect(stockById.get(skuA2Id)).toBe(20)
      expect(stockById.get(skuB1Id)).toBe(20)
    })

    it('transitions paid order through PENDING_PICKUP -> PENDING_DELIVERY -> DELIVERED -> RETURNED without auto-restock', async () => {
      const cartId = await addCartItemViaApi(buyer1Token, skuA1Id, 3)
      const checkoutRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cartId] }])
        .expect(201)

      const { paymentId, orders } = (checkoutRes.body as Envelope<PaymentSessionOrdersPayload>).data
      createdPaymentIds.push(paymentId)
      const orderId = orders[0].id

      // Simulate Slice 4 payment webhook confirmation
      await Promise.all([
        prismaService.payment.update({ where: { id: paymentId }, data: { status: PaymentStatus.SUCCESS } }),
        prismaService.order.update({ where: { id: orderId }, data: { status: OrderStatus.PENDING_PICKUP } }),
      ])

      const manageListRes = await request(app.getHttpServer())
        .get(`${manageOrdersUrl}?status=PENDING_PICKUP`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .expect(200)
      expect((manageListRes.body as Envelope<OrderListPayload>).data.data.map((o) => o.id)).toContain(orderId)

      const manageDetailRes = await request(app.getHttpServer())
        .get(`${manageOrdersUrl}/${orderId}`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .expect(200)
      expect((manageDetailRes.body as Envelope<OrderDetailPayload>).data.payment.status).toBe(PaymentStatus.SUCCESS)

      for (const nextStatus of [OrderStatus.PENDING_DELIVERY, OrderStatus.DELIVERED, OrderStatus.RETURNED]) {
        const patchRes = await request(app.getHttpServer())
          .patch(`${manageOrdersUrl}/${orderId}/status`)
          .set('Authorization', `Bearer ${sellerAToken}`)
          .send({ status: nextStatus })
          .expect(200)

        const updated = (patchRes.body as Envelope<OrderWithItemsPayload>).data
        expect(updated.id).toBe(orderId)
        expect(updated.status).toBe(nextStatus)
        expect(updated.updatedById).toBe(sellerAId)
      }

      // RETURNED must NOT restore SKU stock automatically (20 - 3 = 17)
      const skuAfterReturn = await prismaService.sKU.findUniqueOrThrow({ where: { id: skuA1Id } })
      expect(skuAfterReturn.stock).toBe(17)
    })

    it('cancels only the single seller order on PENDING_PICKUP -> CANCELLED, restores its stock, and preserves Payment=SUCCESS', async () => {
      const stockABefore = (await prismaService.sKU.findUniqueOrThrow({ where: { id: skuA2Id } })).stock
      const stockBBefore = (await prismaService.sKU.findUniqueOrThrow({ where: { id: skuB1Id } })).stock

      const cA = await addCartItemViaApi(buyer1Token, skuA2Id, 2)
      const cB = await addCartItemViaApi(buyer1Token, skuB1Id, 2)

      const checkoutRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([
          { shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cA] },
          { shopId: sellerBId, receiver: DEFAULT_RECEIVER, cartItemIds: [cB] },
        ])
        .expect(201)

      const { paymentId, orders } = (checkoutRes.body as Envelope<PaymentSessionOrdersPayload>).data
      createdPaymentIds.push(paymentId)
      const orderA = orders.find((o) => o.shopId === sellerAId)!
      const orderB = orders.find((o) => o.shopId === sellerBId)!

      // Simulate paid session for both sibling orders
      await Promise.all([
        prismaService.payment.update({ where: { id: paymentId }, data: { status: PaymentStatus.SUCCESS } }),
        prismaService.order.updateMany({ where: { paymentId }, data: { status: OrderStatus.PENDING_PICKUP } }),
      ])

      const cancelRes = await request(app.getHttpServer())
        .patch(`${manageOrdersUrl}/${orderA.id}/status`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .send({ status: OrderStatus.CANCELLED })
        .expect(200)

      const cancelledOrderA = (cancelRes.body as Envelope<OrderWithItemsPayload>).data
      expect(cancelledOrderA.id).toBe(orderA.id)
      expect(cancelledOrderA.status).toBe(OrderStatus.CANCELLED)
      expect(cancelledOrderA.updatedById).toBe(sellerAId)

      const [payment, dbOrderB, skuA2, skuB1] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: paymentId } }),
        prismaService.order.findUniqueOrThrow({ where: { id: orderB.id } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuA2Id } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuB1Id } }),
      ])

      expect(payment.status).toBe(PaymentStatus.SUCCESS)
      expect(dbOrderB.status).toBe(OrderStatus.PENDING_PICKUP)
      expect(skuA2.stock).toBe(stockABefore)
      expect(skuB1.stock).toBe(stockBBefore - 2)
    })

    it('allows Admin to cancel a 2-shop PENDING_PAYMENT session via PATCH /manage-orders/:orderId/status (Option B)', async () => {
      const stockABefore = (await prismaService.sKU.findUniqueOrThrow({ where: { id: skuA2Id } })).stock
      const stockBBefore = (await prismaService.sKU.findUniqueOrThrow({ where: { id: skuB1Id } })).stock

      const cA = await addCartItemViaApi(buyer1Token, skuA2Id, 1)
      const cB = await addCartItemViaApi(buyer1Token, skuB1Id, 1)

      const checkoutRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([
          { shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cA] },
          { shopId: sellerBId, receiver: DEFAULT_RECEIVER, cartItemIds: [cB] },
        ])
        .expect(201)

      const { paymentId, orders } = (checkoutRes.body as Envelope<PaymentSessionOrdersPayload>).data
      createdPaymentIds.push(paymentId)
      const orderA = orders.find((o) => o.shopId === sellerAId)!
      const orderB = orders.find((o) => o.shopId === sellerBId)!

      const adminCancelRes = await request(app.getHttpServer())
        .patch(`${manageOrdersUrl}/${orderA.id}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.CANCELLED })
        .expect(200)

      // Unified OrderWithItems response for target orderId
      const targetOrder = (adminCancelRes.body as Envelope<OrderWithItemsPayload>).data
      expect(targetOrder.id).toBe(orderA.id)
      expect(targetOrder.status).toBe(OrderStatus.CANCELLED)
      expect(targetOrder.updatedById).toBe(adminUserId)

      const [payment, dbOrderB, skuA2, skuB1] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: paymentId } }),
        prismaService.order.findUniqueOrThrow({ where: { id: orderB.id } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuA2Id } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuB1Id } }),
      ])

      expect(dbOrderB.status).toBe(OrderStatus.CANCELLED)
      expect(dbOrderB.updatedById).toBe(adminUserId)
      expect(payment.status).toBe(PaymentStatus.FAILED)
      expect(skuA2.stock).toBe(stockABefore)
      expect(skuB1.stock).toBe(stockBBefore)
    })
  })

  describe('Group 2: Auth (401), RBAC (403), Anti-Enumeration (404), shopId=null, live DB isAdmin, guards, and Zod validation (400)', () => {
    let buyer1PendingPaymentOrderId: number
    let buyer1PendingPickupOrderId: number
    let orphanShopNullOrderId: number
    let buyer1ShopBOrderId: number

    beforeAll(async () => {
      const c1 = await addCartItemViaApi(buyer1Token, skuA2Id, 1)
      const res1 = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [c1] }])
        .expect(201)
      buyer1PendingPaymentOrderId = (res1.body as Envelope<PaymentSessionOrdersPayload>).data.orders[0].id
      createdPaymentIds.push((res1.body as Envelope<PaymentSessionOrdersPayload>).data.paymentId)

      const c2 = await addCartItemViaApi(buyer1Token, skuA2Id, 1)
      const res2 = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [c2] }])
        .expect(201)
      const data2 = (res2.body as Envelope<PaymentSessionOrdersPayload>).data
      buyer1PendingPickupOrderId = data2.orders[0].id
      createdPaymentIds.push(data2.paymentId)
      await Promise.all([
        prismaService.payment.update({ where: { id: data2.paymentId }, data: { status: PaymentStatus.SUCCESS } }),
        prismaService.order.update({
          where: { id: buyer1PendingPickupOrderId },
          data: { status: OrderStatus.PENDING_PICKUP },
        }),
      ])

      const c3 = await addCartItemViaApi(buyer1Token, skuA2Id, 1)
      const res3 = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [c3] }])
        .expect(201)
      const data3 = (res3.body as Envelope<PaymentSessionOrdersPayload>).data
      orphanShopNullOrderId = data3.orders[0].id
      createdPaymentIds.push(data3.paymentId)
      // Simulate Shop deletion (onDelete: SetNull -> order.shopId = null)
      await prismaService.order.update({
        where: { id: orphanShopNullOrderId },
        data: { shopId: null },
      })

      const c4 = await addCartItemViaApi(buyer1Token, skuB1Id, 1)
      const res4 = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerBId, receiver: DEFAULT_RECEIVER, cartItemIds: [c4] }])
        .expect(201)
      const data4 = (res4.body as Envelope<PaymentSessionOrdersPayload>).data
      buyer1ShopBOrderId = data4.orders[0].id
      createdPaymentIds.push(data4.paymentId)
    })

    afterAll(async () => {
      await prismaService.cartItem.deleteMany({
        where: { userId: { in: [buyer1Id, buyer2Id, sellerAId] } },
      })
    })

    it('rejects unauthenticated requests with 401 on all 7 order and manage-order routes', async () => {
      await request(app.getHttpServer()).get(ordersUrl).expect(401)
      await request(app.getHttpServer()).get(`${ordersUrl}/${buyer1PendingPaymentOrderId}`).expect(401)
      await request(app.getHttpServer()).post(ordersUrl).send([]).expect(401)
      await request(app.getHttpServer()).put(`${ordersUrl}/${buyer1PendingPaymentOrderId}/cancel`).expect(401)
      await request(app.getHttpServer()).get(manageOrdersUrl).expect(401)
      await request(app.getHttpServer()).get(`${manageOrdersUrl}/${buyer1PendingPaymentOrderId}`).expect(401)
      await request(app.getHttpServer())
        .patch(`${manageOrdersUrl}/${buyer1PendingPaymentOrderId}/status`)
        .send({ status: OrderStatus.CANCELLED })
        .expect(401)
    })

    it('rejects authenticated users without ORDERS/MANAGE-ORDERS permissions with 403 Error.Forbidden on all 7 routes', async () => {
      for (const reqPromise of [
        request(app.getHttpServer()).get(ordersUrl).set('Authorization', `Bearer ${noPermToken}`),
        request(app.getHttpServer())
          .get(`${ordersUrl}/${buyer1PendingPaymentOrderId}`)
          .set('Authorization', `Bearer ${noPermToken}`),
        request(app.getHttpServer()).post(ordersUrl).set('Authorization', `Bearer ${noPermToken}`).send([]),
        request(app.getHttpServer())
          .put(`${ordersUrl}/${buyer1PendingPaymentOrderId}/cancel`)
          .set('Authorization', `Bearer ${noPermToken}`),
        request(app.getHttpServer()).get(manageOrdersUrl).set('Authorization', `Bearer ${noPermToken}`),
        request(app.getHttpServer())
          .get(`${manageOrdersUrl}/${buyer1PendingPaymentOrderId}`)
          .set('Authorization', `Bearer ${noPermToken}`),
        request(app.getHttpServer())
          .patch(`${manageOrdersUrl}/${buyer1PendingPaymentOrderId}/status`)
          .set('Authorization', `Bearer ${noPermToken}`)
          .send({ status: OrderStatus.CANCELLED }),
      ]) {
        const res = await reqPromise.expect(403)
        expect((res.body as ErrorBody).message).toBe('Error.Forbidden')
      }
    })

    it('enforces anti-enumeration 404 Error.OrderNotFound for cross-buyer and cross-seller access', async () => {
      const buyerGetRes = await request(app.getHttpServer())
        .get(`${ordersUrl}/${buyer1PendingPaymentOrderId}`)
        .set('Authorization', `Bearer ${buyer2Token}`)
        .expect(404)
      expect((buyerGetRes.body as ErrorBody).message).toBe('Error.OrderNotFound')

      const buyerCancelRes = await request(app.getHttpServer())
        .put(`${ordersUrl}/${buyer1PendingPaymentOrderId}/cancel`)
        .set('Authorization', `Bearer ${buyer2Token}`)
        .expect(404)
      expect((buyerCancelRes.body as ErrorBody).message).toBe('Error.OrderNotFound')

      const sellerBGetRes = await request(app.getHttpServer())
        .get(`${manageOrdersUrl}/${buyer1PendingPaymentOrderId}`)
        .set('Authorization', `Bearer ${sellerBToken}`)
        .expect(404)
      expect((sellerBGetRes.body as ErrorBody).message).toBe('Error.OrderNotFound')

      // Even with invalid transition or CANCELLED, wrong shop must still return 404 (not 400/403)
      for (const status of [OrderStatus.PENDING_PICKUP, OrderStatus.PENDING_DELIVERY, OrderStatus.CANCELLED]) {
        const sellerBPatchRes = await request(app.getHttpServer())
          .patch(`${manageOrdersUrl}/${buyer1PendingPaymentOrderId}/status`)
          .set('Authorization', `Bearer ${sellerBToken}`)
          .send({ status })
          .expect(404)
        expect((sellerBPatchRes.body as ErrorBody).message).toBe('Error.OrderNotFound')
      }
    })

    it('blocks Seller with 404 on shopId=null orders while allowing Admin to inspect and update them cleanly', async () => {
      const sellerGet = await request(app.getHttpServer())
        .get(`${manageOrdersUrl}/${orphanShopNullOrderId}`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .expect(404)
      expect((sellerGet.body as ErrorBody).message).toBe('Error.OrderNotFound')

      const sellerPatch = await request(app.getHttpServer())
        .patch(`${manageOrdersUrl}/${orphanShopNullOrderId}/status`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .send({ status: OrderStatus.CANCELLED })
        .expect(404)
      expect((sellerPatch.body as ErrorBody).message).toBe('Error.OrderNotFound')

      const adminGet = await request(app.getHttpServer())
        .get(`${manageOrdersUrl}/${orphanShopNullOrderId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)
      const adminDetail = (adminGet.body as Envelope<OrderDetailPayload>).data
      expect(adminDetail.id).toBe(orphanShopNullOrderId)
      expect(adminDetail.shopId).toBeNull()

      const adminPatch = await request(app.getHttpServer())
        .patch(`${manageOrdersUrl}/${orphanShopNullOrderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.CANCELLED })
        .expect(200)
      const adminUpdated = (adminPatch.body as Envelope<OrderWithItemsPayload>).data
      expect(adminUpdated.id).toBe(orphanShopNullOrderId)
      expect(adminUpdated.shopId).toBeNull()
      expect(adminUpdated.status).toBe(OrderStatus.CANCELLED)
    })

    it('verifies live DB isAdmin against stale ADMIN JWT after role demotion', async () => {
      // Demote user in DB from ADMIN to sellerRole while reusing previously issued ADMIN JWT
      await prismaService.user.update({
        where: { id: demotedAdminUserId },
        data: { roleId: sellerRoleId },
      })

      const listRes = await request(app.getHttpServer())
        .get(`${manageOrdersUrl}?shopId=${sellerAId}`)
        .set('Authorization', `Bearer ${demotedAdminToken}`)
        .expect(403)
      expect((listRes.body as ErrorBody).message).toBe('Error.Forbidden')

      const patchRes = await request(app.getHttpServer())
        .patch(`${manageOrdersUrl}/${buyer1PendingPaymentOrderId}/status`)
        .set('Authorization', `Bearer ${demotedAdminToken}`)
        .send({ status: OrderStatus.CANCELLED })
        .expect(404)
      expect((patchRes.body as ErrorBody).message).toBe('Error.OrderNotFound')
    })

    it('scopes GET /manage-orders for Seller (403 on other shopId, 200 scoped to own shop) and allows free Admin filters', async () => {
      const forbiddenRes = await request(app.getHttpServer())
        .get(`${manageOrdersUrl}?shopId=${sellerBId}`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .expect(403)
      expect((forbiddenRes.body as ErrorBody).message).toBe('Error.Forbidden')

      const sellerScopedRes = await request(app.getHttpServer())
        .get(`${manageOrdersUrl}?userId=${buyer1Id}`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .expect(200)
      const sellerOrders = (sellerScopedRes.body as Envelope<OrderListPayload>).data.data
      expect(sellerOrders.length).toBeGreaterThan(0)
      for (const order of sellerOrders) {
        expect(order.shopId).toBe(sellerAId)
        expect(order.userId).toBe(buyer1Id)
      }

      const adminFilteredRes = await request(app.getHttpServer())
        .get(`${manageOrdersUrl}?shopId=${sellerBId}&userId=${buyer1Id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)
      const adminOrders = (adminFilteredRes.body as Envelope<OrderListPayload>).data.data
      expect(adminOrders.map((o) => o.id)).toContain(buyer1ShopBOrderId)
      for (const order of adminOrders) {
        expect(order.shopId).toBe(sellerBId)
        expect(order.userId).toBe(buyer1Id)
      }
    })

    it('enforces transition rules and role boundaries on cancel/status endpoints', async () => {
      // Seller cannot cancel PENDING_PAYMENT -> 403 Error.Forbidden
      const sellerCancelPending = await request(app.getHttpServer())
        .patch(`${manageOrdersUrl}/${buyer1PendingPaymentOrderId}/status`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .send({ status: OrderStatus.CANCELLED })
        .expect(403)
      expect((sellerCancelPending.body as ErrorBody).message).toBe('Error.Forbidden')

      // Manual PENDING_PAYMENT -> PENDING_PICKUP forbidden for BOTH Seller and Admin -> 400 Error.InvalidOrderStatusTransition
      for (const token of [sellerAToken, adminToken]) {
        const manualPayRes = await request(app.getHttpServer())
          .patch(`${manageOrdersUrl}/${buyer1PendingPaymentOrderId}/status`)
          .set('Authorization', `Bearer ${token}`)
          .send({ status: OrderStatus.PENDING_PICKUP })
          .expect(400)
        expect((manualPayRes.body as ErrorBody).message).toBe('Error.InvalidOrderStatusTransition')
      }

      // Buyer cannot cancel order already in PENDING_PICKUP -> 400 Error.CannotCancelOrder
      const buyerCancelPaid = await request(app.getHttpServer())
        .put(`${ordersUrl}/${buyer1PendingPickupOrderId}/cancel`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(400)
      expect((buyerCancelPaid.body as ErrorBody).message).toBe('Error.CannotCancelOrder')
    })

    it('enforces checkout business guards (own product, wrong shop before blocked shop, blocked shop, cross-user cartItemId)', async () => {
      // Seed direct CartItem for Seller A on own SKU (Cart API blocks adding own SKU, Order API still guards)
      const sellerOwnCart = await prismaService.cartItem.create({
        data: { userId: sellerAId, skuId: skuA1Id, quantity: 1 },
      })
      const selfOrderRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [sellerOwnCart.id] }])
        .expect(400)
      expect((selfOrderRes.body as ErrorBody).message).toBe('Error.CannotOrderOwnProduct')

      // Seed CartItem on blocked shop SKU for Buyer 1
      const blockedShopCart = await prismaService.cartItem.create({
        data: { userId: buyer1Id, skuId: skuBlockedId, quantity: 1 },
      })

      // Wrong shopId MUST fail with SKUNotBelongToShop BEFORE leaking ShopNotAvailable
      const wrongShopRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [blockedShopCart.id] }])
        .expect(400)
      expect((wrongShopRes.body as ErrorBody).message).toBe('Error.SKUNotBelongToShop')

      // Correct shopId pointing to BLOCKED shop fails with ShopNotAvailable
      const blockedShopRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerBlockedId, receiver: DEFAULT_RECEIVER, cartItemIds: [blockedShopCart.id] }])
        .expect(400)
      expect((blockedShopRes.body as ErrorBody).message).toBe('Error.ShopNotAvailable')

      // Buyer 2 attempting to checkout Buyer 1's cartItemId -> 404 Error.NotFoundCartItem
      const crossUserCartRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer2Token}`)
        .send([{ shopId: sellerBlockedId, receiver: DEFAULT_RECEIVER, cartItemIds: [blockedShopCart.id] }])
        .expect(404)
      expect((crossUserCartRes.body as ErrorBody).message).toBe('Error.NotFoundCartItem')
    })

    it('rejects invalid Zod inputs with 400 (duplicate shopId/cartItemIds, overflow page/shopId, bad phone, extra strict fields)', async () => {
      const dupShopRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([
          { shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [1] },
          { shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [2] },
        ])
        .expect(400)
      expect(JSON.stringify(dupShopRes.body)).toContain(OrderValidationError.DuplicateShopInOrder)

      const dupCartRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([
          { shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [10] },
          { shopId: sellerBId, receiver: DEFAULT_RECEIVER, cartItemIds: [10] },
        ])
        .expect(400)
      expect(JSON.stringify(dupCartRes.body)).toContain(OrderValidationError.DuplicateCartItemIdInOrder)

      await request(app.getHttpServer())
        .get(`${ordersUrl}?page=999999999999&limit=10`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(400)

      await request(app.getHttpServer())
        .get(`${manageOrdersUrl}?shopId=${MAX_INT4 + 1}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(400)

      await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([
          {
            shopId: sellerAId,
            receiver: { ...DEFAULT_RECEIVER, phone: '123' },
            cartItemIds: [1],
          },
        ])
        .expect(400)

      await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([
          {
            shopId: sellerAId,
            receiver: DEFAULT_RECEIVER,
            cartItemIds: [1],
            extraStrictField: true,
          },
        ])
        .expect(400)

      await request(app.getHttpServer())
        .patch(`${manageOrdersUrl}/${buyer1PendingPaymentOrderId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: OrderStatus.CANCELLED, extraField: 'nope' })
        .expect(400)
    })
  })

  describe('Group 3: Snapshot immutability, SetNull serialization, multi-SKU rollback, and deleted/unpublished catalog traps', () => {
    afterEach(async () => {
      await prismaService.cartItem.deleteMany({ where: { userId: buyer1Id } })
    })

    it('preserves frozen snapshot values and serializes cleanly when SKU/Product are mutated, soft-deleted, or FK set to null', async () => {
      const c1 = await addCartItemViaApi(buyer1Token, skuSnap1Id, 1)
      const c2 = await addCartItemViaApi(buyer1Token, skuSnap2Id, 2)

      const checkoutRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [c1, c2] }])
        .expect(201)

      const { paymentId, orders } = (checkoutRes.body as Envelope<PaymentSessionOrdersPayload>).data
      createdPaymentIds.push(paymentId)
      const orderId = orders[0].id
      const snap1Id = orders[0].items.find((i) => i.skuId === skuSnap1Id)!.id

      // Mutate live catalog price/name, soft-delete Product + SKUs, and simulate onDelete: SetNull on snapshot #1
      await Promise.all([
        prismaService.sKU.update({
          where: { id: skuSnap1Id },
          data: { price: 400_000, deletedAt: new Date() },
        }),
        prismaService.sKU.update({
          where: { id: skuSnap2Id },
          data: { deletedAt: new Date() },
        }),
        prismaService.product.update({
          where: { id: productASnapshotMutateId },
          data: { name: 'Mutated Product Name', deletedAt: new Date() },
        }),
        prismaService.productSKUSnapshot.update({
          where: { id: snap1Id },
          data: { skuId: null, productId: null },
        }),
      ])

      const detailRes = await request(app.getHttpServer())
        .get(`${ordersUrl}/${orderId}`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)

      const detail = (detailRes.body as Envelope<OrderDetailPayload>).data
      const frozenSnap1 = detail.items.find((i) => i.id === snap1Id)!
      expect(frozenSnap1.skuPrice).toBe(200_000)
      expect(frozenSnap1.productName).toBe(`Order Snapshot Target ${runId}`)
      expect(frozenSnap1.skuId).toBeNull()
      expect(frozenSnap1.productId).toBeNull()
      expect(frozenSnap1.productTranslations.map((t) => t.languageId).sort()).toEqual(['en', 'vi'])
    })

    it('rolls back first SKU stock decrement completely when second SKU is out of stock during multi-SKU checkout', async () => {
      // Seed CartItems directly so qty=3 exceeds skuRb2.stock=1 while skuRb1 (stock=5, qty=2) succeeds first
      const [cart1, cart2] = await Promise.all([
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuRb1Id, quantity: 2 } }),
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuRb2Id, quantity: 3 } }),
      ])

      const [paymentsBefore, ordersBefore] = await Promise.all([
        prismaService.payment.count(),
        prismaService.order.count({ where: { userId: buyer1Id } }),
      ])

      const failRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cart1.id, cart2.id] }])
        .expect(400)
      expect((failRes.body as ErrorBody).message).toBe('Error.OutOfStockSKU')

      const [rb1After, rb2After, paymentsAfter, ordersAfter, remainingCarts] = await Promise.all([
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuRb1Id } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuRb2Id } }),
        prismaService.payment.count(),
        prismaService.order.count({ where: { userId: buyer1Id } }),
        prismaService.cartItem.findMany({ where: { id: { in: [cart1.id, cart2.id] } } }),
      ])

      expect(rb1After.stock).toBe(5)
      expect(rb2After.stock).toBe(1)
      expect(paymentsAfter).toBe(paymentsBefore)
      expect(ordersAfter).toBe(ordersBefore)
      expect(remainingCarts).toHaveLength(2)
    })

    it('cancels cleanly when 1 snapshot SKU is soft-deleted and 1 snapshot has skuId=null, restoring only live SKU stock', async () => {
      const cDead = await addCartItemViaApi(buyer1Token, skuCancelDeadId, 2)
      const cNull = await addCartItemViaApi(buyer1Token, skuCancelNullFkId, 2)
      const cLive = await addCartItemViaApi(buyer1Token, skuCancelLiveId, 3)

      const checkoutRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cDead, cNull, cLive] }])
        .expect(201)

      const { paymentId, orders } = (checkoutRes.body as Envelope<PaymentSessionOrdersPayload>).data
      createdPaymentIds.push(paymentId)
      const orderId = orders[0].id
      const nullFkSnapId = orders[0].items.find((i) => i.skuId === skuCancelNullFkId)!.id

      // Soft-delete skuCancelDead and null out skuId on nullFkSnapId before cancel
      await Promise.all([
        prismaService.sKU.update({ where: { id: skuCancelDeadId }, data: { deletedAt: new Date() } }),
        prismaService.productSKUSnapshot.update({ where: { id: nullFkSnapId }, data: { skuId: null } }),
      ])

      const cancelRes = await request(app.getHttpServer())
        .put(`${ordersUrl}/${orderId}/cancel`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)
      expect((cancelRes.body as Envelope<PaymentSessionOrdersPayload>).data.orders[0].status).toBe(
        OrderStatus.CANCELLED,
      )

      const [deadSku, nullFkSku, liveSku] = await Promise.all([
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuCancelDeadId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuCancelNullFkId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuCancelLiveId } }),
      ])
      expect(deadSku.stock).toBe(8)
      expect(nullFkSku.stock).toBe(8)
      expect(liveSku.stock).toBe(10)
    })

    it('rejects checkout for soft-deleted SKU (404 NotFoundSKU) and draft/scheduled/soft-deleted Product (404 NotFoundProduct)', async () => {
      await Promise.all([
        prismaService.sKU.update({ where: { id: skuSoftDeletedId }, data: { deletedAt: new Date() } }),
        prismaService.product.update({ where: { id: productASoftDeletedId }, data: { deletedAt: new Date() } }),
      ])

      const [cartDelSku, cartDraft, cartSched, cartDelProd] = await Promise.all([
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuSoftDeletedId, quantity: 1 } }),
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuDraftId, quantity: 1 } }),
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuScheduledId, quantity: 1 } }),
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuOfSoftDeletedProductId, quantity: 1 } }),
      ])

      const delSkuRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cartDelSku.id] }])
        .expect(404)
      expect((delSkuRes.body as ErrorBody).message).toBe('Error.NotFoundSKU')

      for (const badCart of [cartDraft, cartSched, cartDelProd]) {
        const res = await request(app.getHttpServer())
          .post(ordersUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [badCart.id] }])
          .expect(404)
        expect((res.body as ErrorBody).message).toBe('Error.NotFoundProduct')
      }
    })
  })

  describe('Group 4: Real PostgreSQL concurrency (5 Promise.all scenarios — oversell, AB-BA deadlock, double/sibling/cross-actor cancel, checkout vs cart delete)', () => {
    afterEach(async () => {
      await prismaService.cartItem.deleteMany({
        where: { userId: { in: [buyer1Id, buyer2Id, buyer3Id, buyer4Id, buyer5Id] } },
      })
    })

    it('4.1 prevents oversell when 5 buyers race for stock=1 (exactly 1x201, 4x400 OutOfStockSKU, 0x500, final stock=0)', async () => {
      const buyers = [
        { id: buyer1Id, token: buyer1Token },
        { id: buyer2Id, token: buyer2Token },
        { id: buyer3Id, token: buyer3Token },
        { id: buyer4Id, token: buyer4Token },
        { id: buyer5Id, token: buyer5Token },
      ]

      const cartItems = await Promise.all(
        buyers.map((buyer) =>
          prismaService.cartItem.create({
            data: { userId: buyer.id, skuId: skuHotId, quantity: 1 },
          }),
        ),
      )

      const responses = await Promise.all(
        buyers.map((buyer, idx) =>
          request(app.getHttpServer())
            .post(ordersUrl)
            .set('Authorization', `Bearer ${buyer.token}`)
            .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cartItems[idx].id] }]),
        ),
      )

      for (const res of responses) {
        if (res.status === 201) {
          createdPaymentIds.push((res.body as Envelope<PaymentSessionOrdersPayload>).data.paymentId)
        }
      }

      const statuses = responses.map((r) => r.status).sort((a, b) => a - b)
      expect(statuses).toEqual([201, 400, 400, 400, 400])

      const failedMessages = responses.filter((r) => r.status === 400).map((r) => (r.body as ErrorBody).message)
      expect(failedMessages).toEqual([
        'Error.OutOfStockSKU',
        'Error.OutOfStockSKU',
        'Error.OutOfStockSKU',
        'Error.OutOfStockSKU',
      ])

      const [hotSku, hotSnapshots] = await Promise.all([
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuHotId } }),
        prismaService.productSKUSnapshot.findMany({ where: { skuId: skuHotId } }),
      ])
      expect(hotSku.stock).toBe(0)
      expect(hotSnapshots).toHaveLength(1)
    })

    it('4.2 avoids AB-BA deadlock when 2 buyers concurrently checkout [Shop A, Shop B] vs [Shop B, Shop A]', async () => {
      const [stockABefore, stockBBefore] = await Promise.all([
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuCrossAId } }).then((s) => s.stock),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuCrossBId } }).then((s) => s.stock),
      ])

      const [b1CartA, b1CartB, b2CartA, b2CartB] = await Promise.all([
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuCrossAId, quantity: 2 } }),
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuCrossBId, quantity: 3 } }),
        prismaService.cartItem.create({ data: { userId: buyer2Id, skuId: skuCrossAId, quantity: 4 } }),
        prismaService.cartItem.create({ data: { userId: buyer2Id, skuId: skuCrossBId, quantity: 1 } }),
      ])

      const [res1, res2] = await Promise.all([
        request(app.getHttpServer())
          .post(ordersUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send([
            { shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [b1CartA.id] },
            { shopId: sellerBId, receiver: DEFAULT_RECEIVER, cartItemIds: [b1CartB.id] },
          ]),
        request(app.getHttpServer())
          .post(ordersUrl)
          .set('Authorization', `Bearer ${buyer2Token}`)
          .send([
            { shopId: sellerBId, receiver: DEFAULT_RECEIVER, cartItemIds: [b2CartB.id] },
            { shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [b2CartA.id] },
          ]),
      ])

      expect([res1.status, res2.status]).toEqual([201, 201])
      createdPaymentIds.push(
        (res1.body as Envelope<PaymentSessionOrdersPayload>).data.paymentId,
        (res2.body as Envelope<PaymentSessionOrdersPayload>).data.paymentId,
      )

      const [skuA, skuB] = await Promise.all([
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuCrossAId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuCrossBId } }),
      ])
      expect(skuA.stock).toBe(stockABefore - 6)
      expect(skuB.stock).toBe(stockBBefore - 4)
    })

    it('4.3 handles parallel double-cancel PUT /orders/:id/cancel without double stock restoration (1x200, 1x400)', async () => {
      const stockBefore = (await prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } })).stock
      const cartId = await addCartItemViaApi(buyer1Token, skuConcAId, 4)

      const checkoutRes = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cartId] }])
        .expect(201)

      const { paymentId, orders } = (checkoutRes.body as Envelope<PaymentSessionOrdersPayload>).data
      createdPaymentIds.push(paymentId)
      const orderId = orders[0].id

      const [res1, res2] = await Promise.all([
        request(app.getHttpServer())
          .put(`${ordersUrl}/${orderId}/cancel`)
          .set('Authorization', `Bearer ${buyer1Token}`),
        request(app.getHttpServer())
          .put(`${ordersUrl}/${orderId}/cancel`)
          .set('Authorization', `Bearer ${buyer1Token}`),
      ])

      const statuses = [res1.status, res2.status].sort((a, b) => a - b)
      expect(statuses).toEqual([200, 400])
      const failedRes = res1.status === 400 ? res1 : res2
      expect((failedRes.body as ErrorBody).message).toBe('Error.CannotCancelOrder')

      const [payment, skuAfter] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: paymentId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } }),
      ])
      expect(payment.status).toBe(PaymentStatus.FAILED)
      expect(skuAfter.stock).toBe(stockBefore)
    })

    it('4.4 handles sibling-cancel and Buyer-vs-Admin concurrent cancel on the same Payment with zero deadlock and single restock', async () => {
      const [stockABefore, stockBBefore] = await Promise.all([
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } }).then((s) => s.stock),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcBId } }).then((s) => s.stock),
      ])

      // Part (a): Buyer concurrently cancels orderA and orderB sharing the same Payment
      const [cA1, cB1] = await Promise.all([
        addCartItemViaApi(buyer1Token, skuConcAId, 2),
        addCartItemViaApi(buyer1Token, skuConcBId, 3),
      ])
      const checkout1 = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([
          { shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cA1] },
          { shopId: sellerBId, receiver: DEFAULT_RECEIVER, cartItemIds: [cB1] },
        ])
        .expect(201)
      const session1 = (checkout1.body as Envelope<PaymentSessionOrdersPayload>).data
      createdPaymentIds.push(session1.paymentId)
      const orderA1 = session1.orders.find((o) => o.shopId === sellerAId)!
      const orderB1 = session1.orders.find((o) => o.shopId === sellerBId)!

      const [sibRes1, sibRes2] = await Promise.all([
        request(app.getHttpServer())
          .put(`${ordersUrl}/${orderA1.id}/cancel`)
          .set('Authorization', `Bearer ${buyer1Token}`),
        request(app.getHttpServer())
          .put(`${ordersUrl}/${orderB1.id}/cancel`)
          .set('Authorization', `Bearer ${buyer1Token}`),
      ])

      expect([sibRes1.status, sibRes2.status].sort((a, b) => a - b)).toEqual([200, 400])
      const sibLoser = sibRes1.status === 400 ? sibRes1 : sibRes2
      expect((sibLoser.body as ErrorBody).message).toBe('Error.CannotCancelOrder')

      const [pay1, skuA1, skuB1] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: session1.paymentId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcBId } }),
      ])
      expect(pay1.status).toBe(PaymentStatus.FAILED)
      expect(skuA1.stock).toBe(stockABefore)
      expect(skuB1.stock).toBe(stockBBefore)

      // Part (b): Buyer PUT /orders/:orderA2/cancel races Admin PATCH /manage-orders/:orderB2/status { CANCELLED }
      const [cA2, cB2] = await Promise.all([
        addCartItemViaApi(buyer1Token, skuConcAId, 2),
        addCartItemViaApi(buyer1Token, skuConcBId, 3),
      ])
      const checkout2 = await request(app.getHttpServer())
        .post(ordersUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send([
          { shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cA2] },
          { shopId: sellerBId, receiver: DEFAULT_RECEIVER, cartItemIds: [cB2] },
        ])
        .expect(201)
      const session2 = (checkout2.body as Envelope<PaymentSessionOrdersPayload>).data
      createdPaymentIds.push(session2.paymentId)
      const orderA2 = session2.orders.find((o) => o.shopId === sellerAId)!
      const orderB2 = session2.orders.find((o) => o.shopId === sellerBId)!

      const [buyerRes, adminRes] = await Promise.all([
        request(app.getHttpServer())
          .put(`${ordersUrl}/${orderA2.id}/cancel`)
          .set('Authorization', `Bearer ${buyer1Token}`),
        request(app.getHttpServer())
          .patch(`${manageOrdersUrl}/${orderB2.id}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: OrderStatus.CANCELLED }),
      ])

      expect([buyerRes.status, adminRes.status].sort((a, b) => a - b)).toEqual([200, 400])
      if (buyerRes.status === 400) {
        expect((buyerRes.body as ErrorBody).message).toBe('Error.CannotCancelOrder')
      } else {
        expect((adminRes.body as ErrorBody).message).toBe('Error.InvalidOrderStatusTransition')
      }

      const [pay2, skuA2, skuB2] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: session2.paymentId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcBId } }),
      ])
      expect(pay2.status).toBe(PaymentStatus.FAILED)
      expect(skuA2.stock).toBe(stockABefore)
      expect(skuB2.stock).toBe(stockBBefore)
    })

    it('4.5 serializes parallel POST /orders and POST /cart/delete on the same cartItemId via advisory lock 1001', async () => {
      const stockBefore = (await prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } })).stock
      const ordersBefore = await prismaService.order.count({ where: { userId: buyer1Id } })
      const cartItemId = await addCartItemViaApi(buyer1Token, skuConcAId, 2)

      const [orderRes, delRes] = await Promise.all([
        request(app.getHttpServer())
          .post(ordersUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send([{ shopId: sellerAId, receiver: DEFAULT_RECEIVER, cartItemIds: [cartItemId] }]),
        request(app.getHttpServer())
          .post(`${cartUrl}/delete`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ cartItemIds: [cartItemId] }),
      ])

      expect(delRes.status).toBe(200)
      expect([201, 404]).toContain(orderRes.status)

      const [skuAfter, ordersAfter, remainingCartItem] = await Promise.all([
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } }),
        prismaService.order.count({ where: { userId: buyer1Id } }),
        prismaService.cartItem.findUnique({ where: { id: cartItemId } }),
      ])

      expect(remainingCartItem).toBeNull()

      if (orderRes.status === 201) {
        createdPaymentIds.push((orderRes.body as Envelope<PaymentSessionOrdersPayload>).data.paymentId)
        expect((delRes.body as Envelope<DeleteCartPayload>).data).toEqual({ deletedCount: 0 })
        expect(skuAfter.stock).toBe(stockBefore - 2)
        expect(ordersAfter).toBe(ordersBefore + 1)
      } else {
        expect((orderRes.body as ErrorBody).message).toBe('Error.NotFoundCartItem')
        expect((delRes.body as Envelope<DeleteCartPayload>).data).toEqual({ deletedCount: 1 })
        expect(skuAfter.stock).toBe(stockBefore)
        expect(ordersAfter).toBe(ordersBefore)
      }
    })
  })
})
