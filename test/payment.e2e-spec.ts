import { getQueueToken } from '@nestjs/bullmq'
import { INestApplication } from '@nestjs/common'
import { DiscoveryModule, DiscoveryService, MetadataScanner } from '@nestjs/core'
import { Test, TestingModule } from '@nestjs/testing'
import { OrderStatus, PaymentStatus, UserStatus } from '@prisma/client'
import { Queue } from 'bullmq'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from 'src/app.module'
import { MAX_INT4 } from 'src/modules/payment/payment.model'
import { CancelPaymentJobPayload, PaymentProducer } from 'src/modules/payment/payment.producer'
import { PaymentService } from 'src/modules/payment/payment.service'
import { envConfig } from 'src/shared/config/env.config'
import {
  generateCancelPaymentJobId,
  PAYMENT_QUEUE_NAME,
  WebhookPaymentStatus,
} from 'src/shared/constants/payment.constant'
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
}

interface CartItemPayload {
  id: number
}

interface OrderSummaryPayload {
  id: number
  shopId: number | null
  status: OrderStatus
  totalAmount: number
  createdAt: string
}

interface PaymentDetailPayload {
  id: number
  status: PaymentStatus
  paymentCode: string
  totalAmount: number
  expiresAt: string
  createdAt: string
  updatedAt: string
  orders: OrderSummaryPayload[]
}

interface CreateOrderPayload {
  paymentId: number
  orders: Array<{
    id: number
    shopId: number | null
    status: OrderStatus
    paymentId: number
  }>
}

interface WebhookResponsePayload {
  success: true
  status: string
  message: string
}

const DEFAULT_RECEIVER = {
  name: 'Nguyen Van B',
  phone: '0909876543',
  address: '456 Nguyen Hue, Quan 1, TP.HCM',
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('PaymentModule (e2e — PostgreSQL + Redis/BullMQ)', () => {
  const runId = `payment_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const apiPrefix = `/${envConfig.API_PREFIX.replace(/^\/+|\/+$/g, '')}`
  const cartUrl = `${apiPrefix}/cart`
  const ordersUrl = `${apiPrefix}/orders`
  const manageOrdersUrl = `${apiPrefix}/manage-orders`
  const paymentUrl = `${apiPrefix}/payment`
  const webhookUrl = `${paymentUrl}/receiver`

  const buyerRoleName = `__TEST_PAYMENT_BUYER_${runId}`
  const noPermRoleName = `__TEST_PAYMENT_NO_PERM_${runId}`
  const gatewayName = `VCB_${runId}`
  const testApiKey = `payment_e2e_secret_key_${runId}_32bytes`

  const originalPaymentApiKey = envConfig.PAYMENT_API_KEY
  const originalPaymentCodePrefix = envConfig.PAYMENT_CODE_PREFIX
  const originalPaymentExpireMs = envConfig.PAYMENT_EXPIRE_MS

  const pastDate = new Date(Date.now() - 60_000)

  let app: INestApplication<App>
  let prismaService: PrismaService
  let hashingService: HashingService
  let tokenService: TokenService
  let paymentService: PaymentService
  let paymentProducer: PaymentProducer
  let paymentQueue: Queue<CancelPaymentJobPayload> | undefined

  let buyerRoleId: number
  let adminUserId: number
  let demotedAdminUserId: number
  let sellerAId: number
  let sellerBId: number
  let buyer1Id: number
  let buyer2Id: number
  let noPermUserId: number

  let adminToken: string
  let demotedAdminToken: string
  let buyer1Token: string
  let buyer2Token: string
  let noPermToken: string

  let brandId: number
  let skuA1Id: number
  let skuB1Id: number
  let skuFracAId: number
  let skuFracBId: number
  let skuExpiryId: number
  let skuWorkerId: number
  let skuSweeperId: number
  let skuConcAId: number
  let skuConcBId: number

  let externalTxCounter = 100_000

  const createdRoleIds: number[] = []
  const createdUserIds: number[] = []
  const createdBrandIds: number[] = []
  const createdProductIds: number[] = []
  const createdPaymentIds: number[] = []

  const nextTxId = () => ++externalTxCounter

  const buildWebhookPayload = (overrides: Record<string, unknown> = {}) => ({
    id: nextTxId(),
    gateway: gatewayName,
    transactionDate: '2026-12-11 14:02:37',
    accountNumber: '0123499999',
    code: null,
    content: 'chuyen khoan khong co ma',
    transferType: 'in',
    transferAmount: 100_000,
    accumulated: 1_000_000,
    subAccount: null,
    referenceCode: `REF_${runId}_${externalTxCounter}`,
    description: 'SePay E2E webhook',
    ...overrides,
  })

  const createProductWithSku = async (params: { ownerId: number; name: string; price: number; stock: number }) => {
    const product = await prismaService.product.create({
      data: {
        name: params.name,
        publishedAt: pastDate,
        basePrice: params.price,
        virtualPrice: params.price + 10_000,
        brandId,
        images: ['https://cdn.example.com/product.png'],
        variants: [{ value: 'Option', options: ['Default'] }],
        createdById: params.ownerId,
        updatedById: params.ownerId,
        skus: {
          create: [
            {
              value: 'Default',
              price: params.price,
              stock: params.stock,
              image: 'https://cdn.example.com/sku.png',
              createdById: params.ownerId,
              updatedById: params.ownerId,
            },
          ],
        },
      },
      include: { skus: true },
    })

    createdProductIds.push(product.id)
    return { productId: product.id, skuId: product.skus[0].id }
  }

  const addCartItem = async (token: string, skuId: number, quantity: number): Promise<number> => {
    const res = await request(app.getHttpServer())
      .post(cartUrl)
      .set('Authorization', `Bearer ${token}`)
      .send({ skuId, quantity })
      .expect(201)
    return (res.body as Envelope<CartItemPayload>).data.id
  }

  const checkoutOrders = async (
    token: string,
    groups: Array<{ shopId: number; items: Array<{ skuId: number; quantity: number }> }>,
  ): Promise<CreateOrderPayload & { requestId: string }> => {
    const payload: Array<{ shopId: number; receiver: typeof DEFAULT_RECEIVER; cartItemIds: number[] }> = []

    for (const group of groups) {
      const cartItemIds: number[] = []
      for (const item of group.items) {
        cartItemIds.push(await addCartItem(token, item.skuId, item.quantity))
      }
      payload.push({
        shopId: group.shopId,
        receiver: DEFAULT_RECEIVER,
        cartItemIds,
      })
    }

    const res = await request(app.getHttpServer())
      .post(ordersUrl)
      .set('Authorization', `Bearer ${token}`)
      .send(payload)
      .expect(201)

    const data = (res.body as Envelope<CreateOrderPayload>).data
    createdPaymentIds.push(data.paymentId)
    return {
      ...data,
      requestId: String(res.headers['x-request-id']),
    }
  }

  beforeAll(async () => {
    envConfig.PAYMENT_API_KEY = testApiKey
    envConfig.PAYMENT_CODE_PREFIX = 'DH'
    envConfig.PAYMENT_EXPIRE_MS = 900_000

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    }).compile()

    app = moduleFixture.createNestApplication()
    app.setGlobalPrefix(envConfig.API_PREFIX)
    app.enableShutdownHooks()
    await app.init()

    prismaService = app.get(PrismaService)
    hashingService = app.get(HashingService)
    tokenService = app.get(TokenService)
    paymentService = app.get(PaymentService)
    paymentProducer = app.get(PaymentProducer)
    try {
      paymentQueue = app.get<Queue<CancelPaymentJobPayload>>(getQueueToken(PAYMENT_QUEUE_NAME), { strict: false })
    } catch {
      paymentQueue = undefined
    }

    const discoveryService = app.get(DiscoveryService)
    const metadataScanner = app.get(MetadataScanner)
    const routes = collectProtectedRoutes(discoveryService, metadataScanner, envConfig.API_PREFIX)
    await syncPermissions(prismaService, routes)

    const [hashedPassword, adminRole, cartPermissions, orderPermissions, paymentPermissions] = await Promise.all([
      hashingService.hash('PaymentTest@123'),
      prismaService.role.findFirstOrThrow({
        where: { name: RoleName.Admin, deletedAt: null },
        select: { id: true, name: true },
      }),
      prismaService.permission.findMany({ where: { module: 'CART', deletedAt: null }, select: { id: true } }),
      prismaService.permission.findMany({ where: { module: 'ORDERS', deletedAt: null }, select: { id: true } }),
      prismaService.permission.findMany({ where: { module: 'PAYMENT', deletedAt: null }, select: { id: true } }),
    ])

    expect(cartPermissions).toHaveLength(4)
    expect(orderPermissions).toHaveLength(4)
    expect(paymentPermissions).toHaveLength(1)

    // Strictly isolated temp roles per runId — never mutate system CLIENT/SELLER/ADMIN roles
    const [buyerRole, noPermRole] = await Promise.all([
      prismaService.role.create({
        data: {
          name: buyerRoleName,
          description: 'Isolated payment buyer role for e2e tests',
          isActive: true,
          permissions: {
            connect: [...cartPermissions, ...orderPermissions, ...paymentPermissions].map((p) => ({ id: p.id })),
          },
        },
      }),
      prismaService.role.create({
        data: {
          name: noPermRoleName,
          description: 'Isolated zero-permission role for payment e2e tests',
          isActive: true,
        },
      }),
    ])

    buyerRoleId = buyerRole.id
    createdRoleIds.push(buyerRole.id, noPermRole.id)

    const createUser = async (prefix: string, roleId: number) => {
      const user = await prismaService.user.create({
        data: {
          email: `${prefix}.${runId}@example.com`,
          name: `${prefix} ${runId}`,
          password: hashedPassword,
          phoneNumber: '0901234567',
          status: UserStatus.ACTIVE,
          roleId,
        },
      })
      createdUserIds.push(user.id)
      return user.id
    }

    ;[adminUserId, demotedAdminUserId, sellerAId, sellerBId, buyer1Id, buyer2Id, noPermUserId] = await Promise.all([
      createUser('admin', adminRole.id),
      createUser('demoted-admin', adminRole.id),
      createUser('seller-a', buyerRole.id),
      createUser('seller-b', buyerRole.id),
      createUser('buyer-1', buyerRole.id),
      createUser('buyer-2', buyerRole.id),
      createUser('no-perm', noPermRole.id),
    ])

    ;[adminToken, demotedAdminToken, buyer1Token, buyer2Token, noPermToken] = await Promise.all([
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
        userId: noPermUserId,
        deviceId: 1,
        roleId: noPermRole.id,
        roleName: noPermRole.name,
      }),
    ])

    const brand = await prismaService.brand.create({
      data: {
        name: `Payment Brand ${runId}`,
        logo: 'https://cdn.example.com/payment-brand.png',
        createdById: sellerAId,
        updatedById: sellerAId,
      },
    })
    brandId = brand.id
    createdBrandIds.push(brandId)

    const [pA1, pB1, pFracA, pFracB, pExpiry, pWorker, pSweeper, pConcA, pConcB] = await Promise.all([
      createProductWithSku({ ownerId: sellerAId, name: `Pay A1 ${runId}`, price: 250_000, stock: 50 }),
      createProductWithSku({ ownerId: sellerBId, name: `Pay B1 ${runId}`, price: 125_000, stock: 50 }),
      createProductWithSku({ ownerId: sellerAId, name: `Pay Frac A ${runId}`, price: 100.4, stock: 20 }),
      createProductWithSku({ ownerId: sellerBId, name: `Pay Frac B ${runId}`, price: 100.4, stock: 20 }),
      createProductWithSku({ ownerId: sellerAId, name: `Pay Expiry ${runId}`, price: 90_000, stock: 20 }),
      createProductWithSku({ ownerId: sellerAId, name: `Pay Worker ${runId}`, price: 80_000, stock: 20 }),
      createProductWithSku({ ownerId: sellerAId, name: `Pay Sweeper ${runId}`, price: 70_000, stock: 30 }),
      createProductWithSku({ ownerId: sellerAId, name: `Pay Conc A ${runId}`, price: 60_000, stock: 50 }),
      createProductWithSku({ ownerId: sellerBId, name: `Pay Conc B ${runId}`, price: 40_000, stock: 50 }),
    ])

    skuA1Id = pA1.skuId
    skuB1Id = pB1.skuId
    skuFracAId = pFracA.skuId
    skuFracBId = pFracB.skuId
    skuExpiryId = pExpiry.skuId
    skuWorkerId = pWorker.skuId
    skuSweeperId = pSweeper.skuId
    skuConcAId = pConcA.skuId
    skuConcBId = pConcB.skuId
  })

  afterAll(async () => {
    envConfig.PAYMENT_API_KEY = originalPaymentApiKey
    envConfig.PAYMENT_CODE_PREFIX = originalPaymentCodePrefix
    envConfig.PAYMENT_EXPIRE_MS = originalPaymentExpireMs

    // Clean up all BullMQ delayed jobs created by this E2E run
    if (createdPaymentIds.length > 0) {
      await Promise.allSettled(createdPaymentIds.map((id) => paymentProducer.removeCancelPaymentJob(id)))
    }

    await prismaService.paymentTransaction.deleteMany({
      where: { gateway: { startsWith: gatewayName } },
    })

    if (createdUserIds.length > 0) {
      const orders = await prismaService.order.findMany({
        where: { userId: { in: createdUserIds } },
        select: { id: true, paymentId: true },
      })
      const orderIds = orders.map((o) => o.id)
      const paymentIds = Array.from(new Set([...createdPaymentIds, ...orders.map((o) => o.paymentId)]))

      if (orderIds.length > 0) {
        await prismaService.productSKUSnapshot.deleteMany({ where: { orderId: { in: orderIds } } })
        await prismaService.order.deleteMany({ where: { id: { in: orderIds } } })
      }
      if (paymentIds.length > 0) {
        await prismaService.payment.deleteMany({ where: { id: { in: paymentIds } } })
      }
      await prismaService.cartItem.deleteMany({ where: { userId: { in: createdUserIds } } })
    }

    if (createdProductIds.length > 0) {
      await prismaService.product.deleteMany({ where: { id: { in: createdProductIds } } })
    }
    if (createdBrandIds.length > 0) {
      await prismaService.brand.deleteMany({ where: { id: { in: createdBrandIds } } })
    }
    if (createdUserIds.length > 0) {
      await prismaService.user.deleteMany({ where: { id: { in: createdUserIds } } })
    }
    if (createdRoleIds.length > 0) {
      await prismaService.role.deleteMany({ where: { id: { in: createdRoleIds } } })
    }

    await app.close()
  })

  describe('Group 1: Happy Path — GET /payment/:paymentId, 8 Always-ACK Webhook statuses, Raw JSON audit & Admin Read', () => {
    let sessionPaymentId: number
    let processedTxId: number
    const expectedTotal = 625_000 // 250_000 * 2 + 125_000 * 1

    it('checks out across 2 shops, returns unified QR detail on GET /payment/:paymentId, and schedules BullMQ job', async () => {
      const created = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuA1Id, quantity: 2 }] },
        { shopId: sellerBId, items: [{ skuId: skuB1Id, quantity: 1 }] },
      ])
      sessionPaymentId = created.paymentId

      const detailRes = await request(app.getHttpServer())
        .get(`${paymentUrl}/${sessionPaymentId}`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)

      const detail = (detailRes.body as Envelope<PaymentDetailPayload>).data
      expect(detail.id).toBe(sessionPaymentId)
      expect(detail.status).toBe(PaymentStatus.PENDING)
      expect(detail.paymentCode).toBe(`DH${sessionPaymentId}`)
      expect(detail.totalAmount).toBe(expectedTotal)
      expect(new Date(detail.expiresAt).getTime() - new Date(detail.createdAt).getTime()).toBe(900_000)
      expect(detail.orders).toHaveLength(2)
      expect(detail.orders[0].id).toBeLessThan(detail.orders[1].id)
      expect(detail.orders.map((o) => o.totalAmount)).toEqual([500_000, 125_000])

      if (paymentQueue) {
        const delayedJob = await paymentQueue.getJob(generateCancelPaymentJobId(sessionPaymentId))
        expect(delayedJob).toBeDefined()
        expect(delayedJob?.data).toEqual({
          paymentId: sessionPaymentId,
          requestId: created.requestId,
        })
      }
    })

    it('records outgoing, invalid-code, not-found, underpaid, and overpaid webhooks as raw 200 Always-ACK while keeping Payment PENDING', async () => {
      // 1. IGNORED_OUTGOING
      const outTxId = nextTxId()
      const outRes = await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(
          buildWebhookPayload({
            id: outTxId,
            transferType: 'out',
            transferAmount: 50_000,
            content: `DH${sessionPaymentId}`,
          }),
        )
        .expect(200)

      // Raw top-level JSON via @SkipTransform() (no envelope data/statusCode)
      const outBody = outRes.body as WebhookResponsePayload & { data?: unknown; statusCode?: unknown }
      expect(outBody.success).toBe(true)
      expect(outBody.status).toBe(WebhookPaymentStatus.IGNORED_OUTGOING)
      expect(outBody.data).toBeUndefined()
      expect(outBody.statusCode).toBeUndefined()

      const outTx = await prismaService.paymentTransaction.findFirst({
        where: { gateway: gatewayName, externalId: String(outTxId) },
      })
      expect(outTx).not.toBeNull()
      expect(outTx?.amountOut).toBe(50_000)
      expect(outTx?.amountIn).toBe(0)

      // 2. INVALID_PAYMENT_CODE
      const invalidCodeTxId = nextTxId()
      const invalidCodeRes = await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(buildWebhookPayload({ id: invalidCodeTxId, code: null, content: 'no code here' }))
        .expect(200)
      expect((invalidCodeRes.body as WebhookResponsePayload).status).toBe(WebhookPaymentStatus.INVALID_PAYMENT_CODE)

      // 3. PAYMENT_NOT_FOUND
      const notFoundTxId = nextTxId()
      const notFoundRes = await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(buildWebhookPayload({ id: notFoundTxId, code: 'DH9999999', content: 'DH9999999' }))
        .expect(200)
      expect((notFoundRes.body as WebhookResponsePayload).status).toBe(WebhookPaymentStatus.PAYMENT_NOT_FOUND)

      // 4. PRICE_NOT_MATCH (underpaid & overpaid)
      const underpaidTxId = nextTxId()
      const underRes = await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(
          buildWebhookPayload({
            id: underpaidTxId,
            code: `DH${sessionPaymentId}`,
            transferAmount: expectedTotal - 1,
          }),
        )
        .expect(200)
      expect((underRes.body as WebhookResponsePayload).status).toBe(WebhookPaymentStatus.PRICE_NOT_MATCH)

      const overpaidTxId = nextTxId()
      const overRes = await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(
          buildWebhookPayload({
            id: overpaidTxId,
            code: `DH${sessionPaymentId}`,
            transferAmount: expectedTotal + 1,
          }),
        )
        .expect(200)
      expect((overRes.body as WebhookResponsePayload).status).toBe(WebhookPaymentStatus.PRICE_NOT_MATCH)

      const paymentAfter = await prismaService.payment.findUniqueOrThrow({ where: { id: sessionPaymentId } })
      expect(paymentAfter.status).toBe(PaymentStatus.PENDING)
    })

    it('processes exact-amount webhook atomically, preserves unknown raw JSON fields & accumulated: null -> 0, removes Redis job, handles replay & duplicate transfer, and allows Admin GET', async () => {
      processedTxId = nextTxId()
      const processedPayload = buildWebhookPayload({
        id: processedTxId,
        code: null,
        content: `MBVCB.12345.dh${sessionPaymentId}.CT`,
        transferAmount: expectedTotal,
        accumulated: null,
        extraGatewayMeta: 'sepay-v2',
      })

      const okRes = await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `apikey ${testApiKey}`)
        .send(processedPayload)
        .expect(200)

      expect(okRes.body).toEqual({
        success: true,
        status: WebhookPaymentStatus.PROCESSED,
        message: expect.any(String) as string,
      })

      const [paymentRow, orderRows, txRow] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: sessionPaymentId } }),
        prismaService.order.findMany({ where: { paymentId: sessionPaymentId }, orderBy: { id: 'asc' } }),
        prismaService.paymentTransaction.findFirstOrThrow({
          where: { gateway: gatewayName, externalId: String(processedTxId) },
        }),
      ])

      expect(paymentRow.status).toBe(PaymentStatus.SUCCESS)
      expect(orderRows.map((o) => o.status)).toEqual([OrderStatus.PENDING_PICKUP, OrderStatus.PENDING_PICKUP])
      expect(txRow.accumulated).toBe(0)
      expect(txRow.transactionDate.toISOString()).toBe('2026-12-11T07:02:37.000Z')
      expect(txRow.body).toContain('"extraGatewayMeta":"sepay-v2"')

      if (paymentQueue) {
        const removedJob = await paymentQueue.getJob(generateCancelPaymentJobId(sessionPaymentId))
        expect(removedJob).toBeUndefined()
      }

      // Replay exact same (gateway, id) -> ALREADY_PROCESSED (no new DB row)
      const countBeforeReplay = await prismaService.paymentTransaction.count({
        where: { gateway: gatewayName, externalId: String(processedTxId) },
      })
      const replayRes = await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(processedPayload)
        .expect(200)
      expect((replayRes.body as WebhookResponsePayload).status).toBe(WebhookPaymentStatus.ALREADY_PROCESSED)
      const countAfterReplay = await prismaService.paymentTransaction.count({
        where: { gateway: gatewayName, externalId: String(processedTxId) },
      })
      expect(countAfterReplay).toBe(countBeforeReplay)

      // Brand-new externalId for already-SUCCESS payment -> PAYMENT_ALREADY_PROCESSED (commits audit tx)
      const lateDupTxId = nextTxId()
      const lateDupRes = await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(
          buildWebhookPayload({
            id: lateDupTxId,
            code: `DH${sessionPaymentId}`,
            transferAmount: expectedTotal,
          }),
        )
        .expect(200)
      expect((lateDupRes.body as WebhookResponsePayload).status).toBe(WebhookPaymentStatus.PAYMENT_ALREADY_PROCESSED)
      const lateDupRow = await prismaService.paymentTransaction.findFirst({
        where: { gateway: gatewayName, externalId: String(lateDupTxId) },
      })
      expect(lateDupRow).not.toBeNull()

      // Admin can inspect Buyer 1's payment detail and see SUCCESS
      const adminDetailRes = await request(app.getHttpServer())
        .get(`${paymentUrl}/${sessionPaymentId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)
      expect((adminDetailRes.body as Envelope<PaymentDetailPayload>).data.status).toBe(PaymentStatus.SUCCESS)
    })
  })

  describe('Group 2: Guard 503/401, RBAC 403, Anti-Enumeration 404, Stale JWT & Zod 400', () => {
    let buyer1PaymentId: number

    beforeAll(async () => {
      const created = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuA1Id, quantity: 1 }] },
      ])
      buyer1PaymentId = created.paymentId
    })

    it('returns 503 Error.PaymentNotConfigured when PAYMENT_API_KEY is empty and restores test key safely', async () => {
      envConfig.PAYMENT_API_KEY = ''
      try {
        const res = await request(app.getHttpServer())
          .post(webhookUrl)
          .set('Authorization', `Apikey ${testApiKey}`)
          .send(buildWebhookPayload())
          .expect(503)
        expect((res.body as ErrorBody).message).toBe('Error.PaymentNotConfigured')
      } finally {
        envConfig.PAYMENT_API_KEY = testApiKey
      }
    })

    it('returns 401 Error.InvalidPaymentAPIKey on missing header, Bearer scheme, and wrong keys of same or different length without RangeError 500', async () => {
      const beforeCount = await prismaService.paymentTransaction.count({ where: { gateway: gatewayName } })
      const wrongSameLength = `${testApiKey.slice(0, -1)}${testApiKey.endsWith('x') ? 'y' : 'x'}`

      await request(app.getHttpServer()).post(webhookUrl).send(buildWebhookPayload()).expect(401)
      await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Bearer ${testApiKey}`)
        .send(buildWebhookPayload())
        .expect(401)
      await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${wrongSameLength}`)
        .send(buildWebhookPayload())
        .expect(401)
      await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', 'Apikey short')
        .send(buildWebhookPayload())
        .expect(401)
      await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}_much_longer_key`)
        .send(buildWebhookPayload())
        .expect(401)

      const afterCount = await prismaService.paymentTransaction.count({ where: { gateway: gatewayName } })
      expect(afterCount).toBe(beforeCount)
    })

    it('rejects malformed webhook payloads with 400 Validation failed', async () => {
      await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(buildWebhookPayload({ transferType: 'invalid' }))
        .expect(400)

      await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(buildWebhookPayload({ transferAmount: 0 }))
        .expect(400)

      await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(buildWebhookPayload({ transferAmount: MAX_INT4 + 1 }))
        .expect(400)

      await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(buildWebhookPayload({ transactionDate: '2026-02-31 12:00:00' }))
        .expect(400)
    })

    it('enforces JWT 401, RBAC 403, anti-enumeration 404, live DB isAdmin (stale JWT), and INT4 param validation on GET /payment/:paymentId', async () => {
      await request(app.getHttpServer()).get(`${paymentUrl}/${buyer1PaymentId}`).expect(401)

      await request(app.getHttpServer())
        .get(`${paymentUrl}/${buyer1PaymentId}`)
        .set('Authorization', `Bearer ${noPermToken}`)
        .expect(403)

      const crossBuyerRes = await request(app.getHttpServer())
        .get(`${paymentUrl}/${buyer1PaymentId}`)
        .set('Authorization', `Bearer ${buyer2Token}`)
        .expect(404)
      expect((crossBuyerRes.body as ErrorBody).message).toBe('Error.PaymentNotFound')

      // Demote admin in live DB and verify stale ADMIN JWT is rejected with 404
      await prismaService.user.update({
        where: { id: demotedAdminUserId },
        data: { roleId: buyerRoleId },
      })
      const staleAdminRes = await request(app.getHttpServer())
        .get(`${paymentUrl}/${buyer1PaymentId}`)
        .set('Authorization', `Bearer ${demotedAdminToken}`)
        .expect(404)
      expect((staleAdminRes.body as ErrorBody).message).toBe('Error.PaymentNotFound')

      // Param overflow > MAX_INT4 -> 400
      await request(app.getHttpServer())
        .get(`${paymentUrl}/${MAX_INT4 + 1}`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(400)
    })
  })

  describe('Group 3: Snapshot Immutability, .4 Rounding, referenceCode "" -> null, Strict Expiry, Real BullMQ 300ms & Sweeper', () => {
    it('reconciles against frozen snapshots (100.4 + 100.4 = 201) after SKU price mutation/soft-delete, serializes shopId=null, and normalizes empty referenceCode to null', async () => {
      const created = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuFracAId, quantity: 1 }] },
        { shopId: sellerBId, items: [{ skuId: skuFracBId, quantity: 1 }] },
      ])

      // Mutate SKU price and soft-delete SKU + set one order's shopId = null
      await Promise.all([
        prismaService.sKU.update({
          where: { id: skuFracAId },
          data: { price: 999_999, deletedAt: new Date() },
        }),
        prismaService.order.update({
          where: { id: created.orders[0].id },
          data: { shopId: null },
        }),
      ])

      const detailRes = await request(app.getHttpServer())
        .get(`${paymentUrl}/${created.paymentId}`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)
      const detail = (detailRes.body as Envelope<PaymentDetailPayload>).data
      expect(detail.totalAmount).toBe(201)
      expect(detail.orders.some((o) => o.shopId === null)).toBe(true)

      const txId = nextTxId()
      const webhookRes = await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(
          buildWebhookPayload({
            id: txId,
            code: `DH${created.paymentId}`,
            transferAmount: 201,
            referenceCode: '   ',
          }),
        )
        .expect(200)

      expect((webhookRes.body as WebhookResponsePayload).status).toBe(WebhookPaymentStatus.PROCESSED)
      const savedTx = await prismaService.paymentTransaction.findFirstOrThrow({
        where: { gateway: gatewayName, externalId: String(txId) },
      })
      expect(savedTx.referenceNumber).toBeNull()
    })

    it('enforces Strict Expiry in Webhook: commits PaymentTransaction, cancels Payment/Orders (updatedById=null), restores stock, and removes Redis job', async () => {
      const stockBefore = (await prismaService.sKU.findUniqueOrThrow({ where: { id: skuExpiryId } })).stock
      const created = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuExpiryId, quantity: 3 }] },
      ])

      // Backdate Payment.createdAt beyond 15m
      await prismaService.payment.update({
        where: { id: created.paymentId },
        data: { createdAt: new Date(Date.now() - 900_000 - 5_000) },
      })

      const txId = nextTxId()
      const res = await request(app.getHttpServer())
        .post(webhookUrl)
        .set('Authorization', `Apikey ${testApiKey}`)
        .send(
          buildWebhookPayload({
            id: txId,
            code: `DH${created.paymentId}`,
            transferAmount: 270_000,
          }),
        )
        .expect(200)

      expect((res.body as WebhookResponsePayload).status).toBe(WebhookPaymentStatus.PAYMENT_EXPIRED)

      const [paymentRow, orders, skuRow, txRow] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: created.paymentId } }),
        prismaService.order.findMany({ where: { paymentId: created.paymentId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuExpiryId } }),
        prismaService.paymentTransaction.findFirst({ where: { gateway: gatewayName, externalId: String(txId) } }),
      ])

      expect(txRow).not.toBeNull()
      expect(paymentRow.status).toBe(PaymentStatus.FAILED)
      expect(orders.every((o) => o.status === OrderStatus.CANCELLED && o.updatedById === null)).toBe(true)
      expect(skuRow.stock).toBe(stockBefore)
    })

    it('automatically cancels an unpaid order after 300ms via real Redis/BullMQ Worker and remains idempotent on repeat call', async () => {
      expect(paymentQueue).toBeDefined()
      const stockBefore = (await prismaService.sKU.findUniqueOrThrow({ where: { id: skuWorkerId } })).stock
      const previousExpireMs = envConfig.PAYMENT_EXPIRE_MS
      let workerPaymentId: number | undefined

      envConfig.PAYMENT_EXPIRE_MS = 300
      try {
        const created = await checkoutOrders(buyer1Token, [
          { shopId: sellerAId, items: [{ skuId: skuWorkerId, quantity: 2 }] },
        ])
        workerPaymentId = created.paymentId

        // Poll until PaymentConsumer cancels the payment in real PostgreSQL
        const deadline = Date.now() + 8_000
        let finalStatus: PaymentStatus = PaymentStatus.PENDING
        while (Date.now() < deadline) {
          const current = await prismaService.payment.findUniqueOrThrow({ where: { id: workerPaymentId } })
          finalStatus = current.status
          if (finalStatus === PaymentStatus.FAILED) {
            break
          }
          await sleep(50)
        }

        expect(finalStatus).toBe(PaymentStatus.FAILED)

        const [orders, skuAfter] = await Promise.all([
          prismaService.order.findMany({ where: { paymentId: workerPaymentId } }),
          prismaService.sKU.findUniqueOrThrow({ where: { id: skuWorkerId } }),
        ])
        expect(orders.every((o) => o.status === OrderStatus.CANCELLED && o.updatedById === null)).toBe(true)
        expect(skuAfter.stock).toBe(stockBefore)

        // Ensure BullMQ job is fully drained/removed BEFORE restoring PAYMENT_EXPIRE_MS in finally
        const jobDeadline = Date.now() + 3_000
        while (Date.now() < jobDeadline && paymentQueue) {
          const job = await paymentQueue.getJob(generateCancelPaymentJobId(workerPaymentId))
          if (!job) break
          await sleep(50)
        }
        await paymentProducer.removeCancelPaymentJob(workerPaymentId)

        // Calling cancelExpiredPayment a 2nd time is idempotent and does not double-restore stock
        const secondAttempt = await paymentService.cancelExpiredPayment(workerPaymentId)
        expect(secondAttempt).toEqual({ status: 'SKIPPED', reason: 'NOT_PENDING' })
        const skuAfterSecond = await prismaService.sKU.findUniqueOrThrow({ where: { id: skuWorkerId } })
        expect(skuAfterSecond.stock).toBe(stockBefore)
      } finally {
        if (workerPaymentId !== undefined) {
          await paymentProducer.removeCancelPaymentJob(workerPaymentId)
        }
        envConfig.PAYMENT_EXPIRE_MS = previousExpireMs
      }
    })

    it('sweeps ONLY expired PENDING payments via PostgreSQL NOW() without touching active PENDING or old SUCCESS payments', async () => {
      const stockBefore = (await prismaService.sKU.findUniqueOrThrow({ where: { id: skuSweeperId } })).stock

      const expired1 = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuSweeperId, quantity: 2 }] },
      ])
      const expired2 = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuSweeperId, quantity: 3 }] },
      ])
      const activePending = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuSweeperId, quantity: 1 }] },
      ])
      const oldSuccess = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuSweeperId, quantity: 4 }] },
      ])

      // Remove BullMQ jobs for these test payments so we verify Sweeper directly
      await Promise.all([
        paymentProducer.removeCancelPaymentJob(expired1.paymentId),
        paymentProducer.removeCancelPaymentJob(expired2.paymentId),
        paymentProducer.removeCancelPaymentJob(activePending.paymentId),
        paymentProducer.removeCancelPaymentJob(oldSuccess.paymentId),
      ])

      const expiredCreatedAt = new Date(Date.now() - 900_000 - 10_000)
      await Promise.all([
        prismaService.payment.update({ where: { id: expired1.paymentId }, data: { createdAt: expiredCreatedAt } }),
        prismaService.payment.update({ where: { id: expired2.paymentId }, data: { createdAt: expiredCreatedAt } }),
        prismaService.payment.update({
          where: { id: oldSuccess.paymentId },
          data: { status: PaymentStatus.SUCCESS, createdAt: expiredCreatedAt },
        }),
      ])

      // Call Sweeper WITHOUT now argument -> uses real PostgreSQL NOW() AT TIME ZONE 'UTC'
      const summary = await paymentService.cancelExpiredPayments()
      expect(summary.cancelledCount).toBeGreaterThanOrEqual(2)

      const [p1, p2, p3, p4, skuAfter] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: expired1.paymentId } }),
        prismaService.payment.findUniqueOrThrow({ where: { id: expired2.paymentId } }),
        prismaService.payment.findUniqueOrThrow({ where: { id: activePending.paymentId } }),
        prismaService.payment.findUniqueOrThrow({ where: { id: oldSuccess.paymentId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuSweeperId } }),
      ])

      expect(p1.status).toBe(PaymentStatus.FAILED)
      expect(p2.status).toBe(PaymentStatus.FAILED)
      expect(p3.status).toBe(PaymentStatus.PENDING)
      expect(p4.status).toBe(PaymentStatus.SUCCESS)
      // 2 + 3 restored; 1 (activePending) + 4 (oldSuccess) remain deducted
      expect(skuAfter.stock).toBe(stockBefore - 5)
    })
  })

  describe('Group 4: Real PostgreSQL Concurrency (4 Promise.all race scenarios — zero 500/deadlock, single restock)', () => {
    it('4.1 Duplicate Webhook Storm: 5 concurrent identical webhooks produce exactly 1 PROCESSED, 4 ALREADY_PROCESSED, 0x500, and 1 DB row', async () => {
      const created = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuConcAId, quantity: 1 }] },
        { shopId: sellerBId, items: [{ skuId: skuConcBId, quantity: 1 }] },
      ])
      const stormTxId = nextTxId()
      const payload = buildWebhookPayload({
        id: stormTxId,
        code: `DH${created.paymentId}`,
        transferAmount: 100_000,
      })

      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app.getHttpServer()).post(webhookUrl).set('Authorization', `Apikey ${testApiKey}`).send(payload),
        ),
      )

      expect(responses.every((r) => r.status === 200)).toBe(true)
      const statuses = responses.map((r) => (r.body as WebhookResponsePayload).status)
      expect(statuses.filter((s) => s === WebhookPaymentStatus.PROCESSED)).toHaveLength(1)
      expect(statuses.filter((s) => s === WebhookPaymentStatus.ALREADY_PROCESSED)).toHaveLength(4)

      const [txCount, paymentRow, orders] = await Promise.all([
        prismaService.paymentTransaction.count({ where: { gateway: gatewayName, externalId: String(stormTxId) } }),
        prismaService.payment.findUniqueOrThrow({ where: { id: created.paymentId } }),
        prismaService.order.findMany({ where: { paymentId: created.paymentId } }),
      ])
      expect(txCount).toBe(1)
      expect(paymentRow.status).toBe(PaymentStatus.SUCCESS)
      expect(orders.every((o) => o.status === OrderStatus.PENDING_PICKUP)).toBe(true)
    })

    it('4.2 Webhook vs Buyer Cancel Race: 0 deadlock/500 and consistent final state', async () => {
      const [stockABefore, stockBBefore] = await Promise.all([
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } }).then((s) => s.stock),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcBId } }).then((s) => s.stock),
      ])
      const created = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuConcAId, quantity: 2 }] },
        { shopId: sellerBId, items: [{ skuId: skuConcBId, quantity: 1 }] },
      ])
      const txId = nextTxId()

      const [webhookRes, cancelRes] = await Promise.all([
        request(app.getHttpServer())
          .post(webhookUrl)
          .set('Authorization', `Apikey ${testApiKey}`)
          .send(buildWebhookPayload({ id: txId, code: `DH${created.paymentId}`, transferAmount: 160_000 })),
        request(app.getHttpServer())
          .put(`${ordersUrl}/${created.orders[0].id}/cancel`)
          .set('Authorization', `Bearer ${buyer1Token}`),
      ])

      expect(webhookRes.status).toBe(200)
      expect([200, 400]).toContain(cancelRes.status)

      const webhookStatus = (webhookRes.body as WebhookResponsePayload).status
      const [paymentRow, orders, stockAAfter, stockBAfter, txRow] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: created.paymentId } }),
        prismaService.order.findMany({ where: { paymentId: created.paymentId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } }).then((s) => s.stock),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcBId } }).then((s) => s.stock),
        prismaService.paymentTransaction.findFirst({ where: { gateway: gatewayName, externalId: String(txId) } }),
      ])

      expect(txRow).not.toBeNull()
      if (webhookStatus === WebhookPaymentStatus.PROCESSED) {
        expect(cancelRes.status).toBe(400)
        expect(paymentRow.status).toBe(PaymentStatus.SUCCESS)
        expect(orders.every((o) => o.status === OrderStatus.PENDING_PICKUP)).toBe(true)
        expect(stockAAfter).toBe(stockABefore - 2)
        expect(stockBAfter).toBe(stockBBefore - 1)
      } else {
        expect(webhookStatus).toBe(WebhookPaymentStatus.PAYMENT_ALREADY_PROCESSED)
        expect(cancelRes.status).toBe(200)
        expect(paymentRow.status).toBe(PaymentStatus.FAILED)
        expect(orders.every((o) => o.status === OrderStatus.CANCELLED)).toBe(true)
        expect(stockAAfter).toBe(stockABefore)
        expect(stockBAfter).toBe(stockBBefore)
      }
    })

    it('4.3 Webhook vs Admin Cancel Race: 0 deadlock/500 and consistent final state', async () => {
      const [stockABefore, stockBBefore] = await Promise.all([
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } }).then((s) => s.stock),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcBId } }).then((s) => s.stock),
      ])
      const created = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuConcAId, quantity: 1 }] },
        { shopId: sellerBId, items: [{ skuId: skuConcBId, quantity: 2 }] },
      ])
      const txId = nextTxId()

      const [webhookRes, adminCancelRes] = await Promise.all([
        request(app.getHttpServer())
          .post(webhookUrl)
          .set('Authorization', `Apikey ${testApiKey}`)
          .send(buildWebhookPayload({ id: txId, code: `DH${created.paymentId}`, transferAmount: 140_000 })),
        request(app.getHttpServer())
          .patch(`${manageOrdersUrl}/${created.orders[1].id}/status`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ status: OrderStatus.CANCELLED }),
      ])

      expect(webhookRes.status).toBe(200)
      expect([200, 400]).toContain(adminCancelRes.status)

      const webhookStatus = (webhookRes.body as WebhookResponsePayload).status
      const [paymentRow, orders, stockAAfter, stockBAfter, txRow] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: created.paymentId } }),
        prismaService.order.findMany({ where: { paymentId: created.paymentId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } }).then((s) => s.stock),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcBId } }).then((s) => s.stock),
        prismaService.paymentTransaction.findFirst({ where: { gateway: gatewayName, externalId: String(txId) } }),
      ])

      expect(txRow).not.toBeNull()
      if (webhookStatus === WebhookPaymentStatus.PROCESSED) {
        // If Admin ran AFTER Webhook moved order to PENDING_PICKUP, Admin's single-order cancel is also valid (PENDING_PICKUP -> CANCELLED on order[1] only)
        expect(paymentRow.status).toBe(PaymentStatus.SUCCESS)
        if (adminCancelRes.status === 200) {
          const order0 = orders.find((o) => o.id === created.orders[0].id)!
          const order1 = orders.find((o) => o.id === created.orders[1].id)!
          expect(order0.status).toBe(OrderStatus.PENDING_PICKUP)
          expect(order1.status).toBe(OrderStatus.CANCELLED)
          expect(stockAAfter).toBe(stockABefore - 1)
          expect(stockBAfter).toBe(stockBBefore)
        } else {
          expect(orders.every((o) => o.status === OrderStatus.PENDING_PICKUP)).toBe(true)
          expect(stockAAfter).toBe(stockABefore - 1)
          expect(stockBAfter).toBe(stockBBefore - 2)
        }
      } else {
        expect(webhookStatus).toBe(WebhookPaymentStatus.PAYMENT_ALREADY_PROCESSED)
        expect(adminCancelRes.status).toBe(200)
        expect(paymentRow.status).toBe(PaymentStatus.FAILED)
        expect(orders.every((o) => o.status === OrderStatus.CANCELLED)).toBe(true)
        expect(stockAAfter).toBe(stockABefore)
        expect(stockBAfter).toBe(stockBBefore)
      }
    })

    it('4.4 Strict-Expiry Webhook vs Consumer/Sweeper Race: 0 deadlock/500, single stock restoration, and PaymentTransaction persisted', async () => {
      const [stockABefore, stockBBefore] = await Promise.all([
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } }).then((s) => s.stock),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcBId } }).then((s) => s.stock),
      ])
      const created = await checkoutOrders(buyer1Token, [
        { shopId: sellerAId, items: [{ skuId: skuConcAId, quantity: 2 }] },
        { shopId: sellerBId, items: [{ skuId: skuConcBId, quantity: 3 }] },
      ])

      await prismaService.payment.update({
        where: { id: created.paymentId },
        data: { createdAt: new Date(Date.now() - 900_000 - 5_000) },
      })

      const txId = nextTxId()
      const [webhookRes, expiryResult] = await Promise.all([
        request(app.getHttpServer())
          .post(webhookUrl)
          .set('Authorization', `Apikey ${testApiKey}`)
          .send(buildWebhookPayload({ id: txId, code: `DH${created.paymentId}`, transferAmount: 240_000 })),
        paymentService.cancelExpiredPayment(created.paymentId),
      ])

      expect(webhookRes.status).toBe(200)
      const webhookStatus = (webhookRes.body as WebhookResponsePayload).status
      expect([WebhookPaymentStatus.PAYMENT_EXPIRED, WebhookPaymentStatus.PAYMENT_ALREADY_PROCESSED]).toContain(
        webhookStatus,
      )

      if (webhookStatus === WebhookPaymentStatus.PAYMENT_EXPIRED) {
        expect(expiryResult).toEqual({ status: 'SKIPPED', reason: 'NOT_PENDING' })
      } else {
        expect(expiryResult.status).toBe('CANCELLED')
      }

      const [paymentRow, orders, stockAAfter, stockBAfter, txRow] = await Promise.all([
        prismaService.payment.findUniqueOrThrow({ where: { id: created.paymentId } }),
        prismaService.order.findMany({ where: { paymentId: created.paymentId } }),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcAId } }).then((s) => s.stock),
        prismaService.sKU.findUniqueOrThrow({ where: { id: skuConcBId } }).then((s) => s.stock),
        prismaService.paymentTransaction.findFirst({ where: { gateway: gatewayName, externalId: String(txId) } }),
      ])

      expect(txRow).not.toBeNull()
      expect(paymentRow.status).toBe(PaymentStatus.FAILED)
      expect(orders.every((o) => o.status === OrderStatus.CANCELLED)).toBe(true)
      expect(stockAAfter).toBe(stockABefore)
      expect(stockBAfter).toBe(stockBBefore)
    })
  })
})
