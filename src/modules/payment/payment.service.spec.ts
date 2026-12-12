import { Logger } from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { envConfig } from 'src/shared/config/env.config'
import { OrderStatus } from 'src/shared/constants/order.constant'
import { PaymentStatus, WebhookPaymentStatus } from 'src/shared/constants/payment.constant'
import { ForbiddenAccessException } from 'src/shared/error'
import { SharedPaymentRepository } from 'src/shared/repositories/shared-payment.repo'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { PrismaService } from 'src/shared/services/prisma.service'
import { PaymentNotFoundException } from './payment.error'
import { WebhookPaymentBodyType } from './payment.model'
import { PaymentDetailRow, PaymentRepo, ProcessWebhookResult } from './payment.repo'
import { PaymentService } from './payment.service'

describe('PaymentService & PaymentRepo (F2: getDetail & F3: receiver)', () => {
  const ADMIN_ROLE_ID = 1
  const CLIENT_ROLE_ID = 2
  const ADMIN_USER_ID = 1
  const BUYER_1_ID = 7
  const BUYER_2_ID = 8

  const createdAt = new Date('2026-12-11T00:00:00.000Z')
  const updatedAt = new Date('2026-12-11T00:05:00.000Z')

  const originalPrefix = envConfig.PAYMENT_CODE_PREFIX
  const originalExpireMs = envConfig.PAYMENT_EXPIRE_MS

  const makePaymentRow = (overrides: Partial<PaymentDetailRow> = {}): PaymentDetailRow => ({
    id: 105,
    status: PaymentStatus.PENDING,
    createdAt,
    updatedAt,
    orders: [
      {
        id: 10,
        userId: BUYER_1_ID,
        shopId: 2,
        status: OrderStatus.PENDING_PAYMENT,
        createdAt,
        items: [
          { skuPrice: 250_000, quantity: 2 },
          { skuPrice: 50_000, quantity: 1 },
        ],
      },
      {
        id: 11,
        userId: BUYER_1_ID,
        shopId: 3,
        status: OrderStatus.PENDING_PAYMENT,
        createdAt,
        items: [{ skuPrice: 125_000, quantity: 1 }],
      },
    ],
    ...overrides,
  })

  afterEach(() => {
    envConfig.PAYMENT_CODE_PREFIX = originalPrefix
    envConfig.PAYMENT_EXPIRE_MS = originalExpireMs
  })

  describe('PaymentRepo.findDetailById', () => {
    let repo: PaymentRepo
    let prismaService: {
      payment: {
        findUnique: jest.Mock
      }
    }

    beforeEach(() => {
      prismaService = {
        payment: {
          findUnique: jest.fn(),
        },
      }
      const prisma = prismaService as unknown as PrismaService
      repo = new PaymentRepo(prisma, new SharedPaymentRepository(prisma))
    })

    it('loads payment with active orders and snapshot prices ordered by id ASC without joining Product/SKU/User', async () => {
      const row = makePaymentRow()
      prismaService.payment.findUnique.mockResolvedValue(row)

      const result = await repo.findDetailById(105)

      expect(prismaService.payment.findUnique).toHaveBeenCalledWith({
        where: { id: 105 },
        select: {
          id: true,
          status: true,
          createdAt: true,
          updatedAt: true,
          orders: {
            where: { deletedAt: null },
            orderBy: { id: 'asc' },
            select: {
              id: true,
              userId: true,
              shopId: true,
              status: true,
              createdAt: true,
              items: {
                orderBy: { id: 'asc' },
                select: {
                  skuPrice: true,
                  quantity: true,
                },
              },
            },
          },
        },
      })
      expect(result).toEqual(row)
    })

    it('returns null when payment does not exist', async () => {
      prismaService.payment.findUnique.mockResolvedValue(null)

      const result = await repo.findDetailById(9999)

      expect(result).toBeNull()
    })
  })

  describe('PaymentService.getDetail', () => {
    let service: PaymentService
    let paymentRepo: {
      findDetailById: jest.Mock
    }
    let sharedUserRepository: {
      findUnique: jest.Mock
    }
    let sharedRoleRepository: {
      getAdminRoleId: jest.Mock
    }

    beforeEach(async () => {
      envConfig.PAYMENT_CODE_PREFIX = 'DH'
      envConfig.PAYMENT_EXPIRE_MS = 86_400_000

      paymentRepo = {
        findDetailById: jest.fn(),
      }
      sharedUserRepository = {
        findUnique: jest.fn(),
      }
      sharedRoleRepository = {
        getAdminRoleId: jest.fn().mockResolvedValue(ADMIN_ROLE_ID),
      }

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          PaymentService,
          { provide: PaymentRepo, useValue: paymentRepo },
          { provide: SharedUserRepository, useValue: sharedUserRepository },
          { provide: SharedRoleRepository, useValue: sharedRoleRepository },
        ],
      }).compile()

      service = module.get(PaymentService)
    })

    it('returns payment detail for the owner buyer with unified paymentCode, totalAmount, and expiresAt', async () => {
      paymentRepo.findDetailById.mockResolvedValue(makePaymentRow())
      sharedUserRepository.findUnique.mockResolvedValue({ id: BUYER_1_ID, roleId: CLIENT_ROLE_ID })

      const result = await service.getDetail({ paymentId: 105, actorUserId: BUYER_1_ID })

      expect(result).toEqual({
        id: 105,
        status: PaymentStatus.PENDING,
        paymentCode: 'DH105',
        totalAmount: 675_000,
        expiresAt: new Date('2026-12-12T00:00:00.000Z'),
        createdAt,
        updatedAt,
        orders: [
          {
            id: 10,
            shopId: 2,
            status: OrderStatus.PENDING_PAYMENT,
            totalAmount: 550_000,
            createdAt,
          },
          {
            id: 11,
            shopId: 3,
            status: OrderStatus.PENDING_PAYMENT,
            totalAmount: 125_000,
            createdAt,
          },
        ],
      })
    })

    it('rounds flattened session snapshots once so two 100.4 orders total 201 (matching webhook reconciliation)', async () => {
      paymentRepo.findDetailById.mockResolvedValue(
        makePaymentRow({
          orders: [
            {
              id: 10,
              userId: BUYER_1_ID,
              shopId: 2,
              status: OrderStatus.PENDING_PAYMENT,
              createdAt,
              items: [{ skuPrice: 100.4, quantity: 1 }],
            },
            {
              id: 11,
              userId: BUYER_1_ID,
              shopId: 3,
              status: OrderStatus.PENDING_PAYMENT,
              createdAt,
              items: [{ skuPrice: 100.4, quantity: 1 }],
            },
          ],
        }),
      )
      sharedUserRepository.findUnique.mockResolvedValue({ id: BUYER_1_ID, roleId: CLIENT_ROLE_ID })

      const result = await service.getDetail({ paymentId: 105, actorUserId: BUYER_1_ID })

      expect(result.totalAmount).toBe(201)
      expect(result.orders.map((o) => o.totalAmount)).toEqual([100, 100])
    })

    it('reads PAYMENT_CODE_PREFIX and PAYMENT_EXPIRE_MS dynamically at runtime', async () => {
      envConfig.PAYMENT_CODE_PREFIX = 'ORD'
      envConfig.PAYMENT_EXPIRE_MS = 3_600_000
      paymentRepo.findDetailById.mockResolvedValue(makePaymentRow())
      sharedUserRepository.findUnique.mockResolvedValue({ id: BUYER_1_ID, roleId: CLIENT_ROLE_ID })

      const result = await service.getDetail({ paymentId: 105, actorUserId: BUYER_1_ID })

      expect(result.paymentCode).toBe('ORD105')
      expect(result.expiresAt).toEqual(new Date('2026-12-11T01:00:00.000Z'))
    })

    it('throws 404 Error.PaymentNotFound when payment does not exist', async () => {
      paymentRepo.findDetailById.mockResolvedValue(null)
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })

      await expect(service.getDetail({ paymentId: 9999, actorUserId: ADMIN_USER_ID })).rejects.toThrow(
        PaymentNotFoundException,
      )
    })

    it('throws anti-enumeration 404 Error.PaymentNotFound when non-admin buyer does not own the payment', async () => {
      paymentRepo.findDetailById.mockResolvedValue(makePaymentRow())
      sharedUserRepository.findUnique.mockResolvedValue({ id: BUYER_2_ID, roleId: CLIENT_ROLE_ID })

      await expect(service.getDetail({ paymentId: 105, actorUserId: BUYER_2_ID })).rejects.toThrow(
        PaymentNotFoundException,
      )
    })

    it('throws 404 Error.PaymentNotFound for non-admin buyer when payment has 0 active orders (blocks [].every vacuous truth)', async () => {
      paymentRepo.findDetailById.mockResolvedValue(makePaymentRow({ orders: [] }))
      sharedUserRepository.findUnique.mockResolvedValue({ id: BUYER_1_ID, roleId: CLIENT_ROLE_ID })

      await expect(service.getDetail({ paymentId: 105, actorUserId: BUYER_1_ID })).rejects.toThrow(
        PaymentNotFoundException,
      )
    })

    it('allows live DB Admin to inspect any payment including orders with shopId: null or 0 active orders', async () => {
      paymentRepo.findDetailById.mockResolvedValue(
        makePaymentRow({
          orders: [
            {
              id: 10,
              userId: BUYER_1_ID,
              shopId: null,
              status: OrderStatus.PENDING_PAYMENT,
              createdAt,
              items: [{ skuPrice: 300_000, quantity: 1 }],
            },
          ],
        }),
      )
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })

      const result = await service.getDetail({ paymentId: 105, actorUserId: ADMIN_USER_ID })

      expect(result.orders[0].shopId).toBeNull()
      expect(result.totalAmount).toBe(300_000)

      paymentRepo.findDetailById.mockResolvedValue(makePaymentRow({ orders: [] }))
      const emptyOrdersResult = await service.getDetail({ paymentId: 105, actorUserId: ADMIN_USER_ID })
      expect(emptyOrdersResult.orders).toEqual([])
      expect(emptyOrdersResult.totalAmount).toBe(0)
    })

    it('throws 403 Error.Forbidden when actor user is missing in live DB', async () => {
      paymentRepo.findDetailById.mockResolvedValue(makePaymentRow())
      sharedUserRepository.findUnique.mockResolvedValue(null)

      await expect(service.getDetail({ paymentId: 105, actorUserId: 999 })).rejects.toThrow(ForbiddenAccessException)
    })
  })

  describe('PaymentRepo.processWebhook (F3)', () => {
    let repo: PaymentRepo
    let sharedPaymentRepo: {
      lockPaymentAndOrdersInTx: jest.Mock
      cancelPaymentSessionInTx: jest.Mock
    }
    let tx: {
      paymentTransaction: {
        create: jest.Mock
      }
      productSKUSnapshot: {
        findMany: jest.Mock
      }
      payment: {
        updateMany: jest.Mock
      }
      order: {
        updateMany: jest.Mock
      }
    }
    let transactionMock: jest.Mock

    const expireMs = 86_400_000
    const paymentCreatedAt = new Date('2026-12-11T00:00:00.000Z')
    const exactExpiresAt = new Date('2026-12-12T00:00:00.000Z')

    const makeWebhookBody = (overrides: Partial<WebhookPaymentBodyType> = {}): WebhookPaymentBodyType => ({
      id: 92704,
      gateway: '  Vietcombank  ',
      transactionDate: '2026-12-11 14:02:37',
      accountNumber: ' 0123499999 ',
      code: null,
      content: 'chuyen tien DH105',
      transferType: 'in',
      transferAmount: 675_000,
      accumulated: 19_077_000,
      subAccount: null,
      referenceCode: '  MBVCB.3278907687  ',
      description: 'SMS raw',
      ...overrides,
    })

    const makeLockedOrders = () => [
      { id: 10, userId: BUYER_1_ID, shopId: 2, status: OrderStatus.PENDING_PAYMENT, paymentId: 105 },
      { id: 11, userId: BUYER_1_ID, shopId: 3, status: OrderStatus.PENDING_PAYMENT, paymentId: 105 },
    ]

    beforeEach(() => {
      tx = {
        paymentTransaction: {
          create: jest.fn().mockResolvedValue({ id: 1 }),
        },
        productSKUSnapshot: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        payment: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        order: {
          updateMany: jest.fn().mockResolvedValue({ count: 2 }),
        },
      }
      transactionMock = jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx))
      sharedPaymentRepo = {
        lockPaymentAndOrdersInTx: jest.fn(),
        cancelPaymentSessionInTx: jest.fn().mockResolvedValue([10, 11]),
      }
      repo = new PaymentRepo(
        { $transaction: transactionMock } as unknown as PrismaService,
        sharedPaymentRepo as unknown as SharedPaymentRepository,
      )
    })

    it('returns ALREADY_PROCESSED when INSERT PaymentTransaction hits P2002 unique violation', async () => {
      const p2002Error = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: '6.4.1',
      })
      tx.paymentTransaction.create.mockRejectedValueOnce(p2002Error)

      const body = makeWebhookBody()
      const result = await repo.processWebhook({
        body,
        rawBody: JSON.stringify(body),
        prefix: 'DH',
        expireMs,
      })

      expect(result).toEqual({ status: 'ALREADY_PROCESSED' })
      expect(sharedPaymentRepo.lockPaymentAndOrdersInTx).not.toHaveBeenCalled()
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.order.updateMany).not.toHaveBeenCalled()
    })

    it('rethrows non-P2002 database errors so the transaction rolls back and returns 5xx', async () => {
      const dbDownError = new Error('Connection terminated unexpectedly')
      tx.paymentTransaction.create.mockRejectedValueOnce(dbDownError)

      const body = makeWebhookBody()
      await expect(
        repo.processWebhook({
          body,
          rawBody: JSON.stringify(body),
          prefix: 'DH',
          expireMs,
        }),
      ).rejects.toThrow(dbDownError)
    })

    it('persists outgoing transaction with normalized empty referenceCode -> null, accumulated: null -> 0, and rawBody with extra fields, returning IGNORED_OUTGOING', async () => {
      const body = makeWebhookBody({
        transferType: 'out',
        transferAmount: 50_000,
        accumulated: null,
        referenceCode: '   ',
      })
      const rawBody = JSON.stringify({ ...body, extraGatewayMeta: 'sepay-v2' })

      const result = await repo.processWebhook({
        body,
        rawBody,
        prefix: 'DH',
        expireMs,
      })

      expect(result).toEqual({ status: 'IGNORED_OUTGOING' })
      expect(tx.paymentTransaction.create).toHaveBeenCalledWith({
        data: {
          gateway: 'Vietcombank',
          externalId: '92704',
          transactionDate: new Date('2026-12-11T07:02:37.000Z'),
          accountNumber: '0123499999',
          subAccount: null,
          amountIn: 0,
          amountOut: 50_000,
          accumulated: 0,
          code: null,
          transactionContent: 'chuyen tien DH105',
          referenceNumber: null,
          body: rawBody,
        },
      })
      expect(sharedPaymentRepo.lockPaymentAndOrdersInTx).not.toHaveBeenCalled()
    })

    it('persists transaction and returns INVALID_PAYMENT_CODE when neither code nor content contains a valid payment code', async () => {
      const body = makeWebhookBody({ code: null, content: 'chuyen khoan khong co ma don' })

      const result = await repo.processWebhook({
        body,
        rawBody: JSON.stringify(body),
        prefix: 'DH',
        expireMs,
      })

      expect(result).toEqual({ status: 'INVALID_PAYMENT_CODE' })
      expect(tx.paymentTransaction.create).toHaveBeenCalledTimes(1)
      expect(sharedPaymentRepo.lockPaymentAndOrdersInTx).not.toHaveBeenCalled()
    })

    it('persists transaction and returns PAYMENT_NOT_FOUND when locked Payment row does not exist', async () => {
      sharedPaymentRepo.lockPaymentAndOrdersInTx.mockResolvedValueOnce({ payment: null, orders: [] })
      const body = makeWebhookBody({ content: 'DH9999' })

      const result = await repo.processWebhook({
        body,
        rawBody: JSON.stringify(body),
        prefix: 'DH',
        expireMs,
      })

      expect(result).toEqual({ status: 'PAYMENT_NOT_FOUND', paymentId: 9999 })
      expect(sharedPaymentRepo.lockPaymentAndOrdersInTx).toHaveBeenCalledWith(tx, 9999)
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
    })

    it('returns PAYMENT_ALREADY_PROCESSED when Payment is not PENDING or has 0 PENDING_PAYMENT orders', async () => {
      sharedPaymentRepo.lockPaymentAndOrdersInTx.mockResolvedValueOnce({
        payment: { id: 105, status: PaymentStatus.SUCCESS, createdAt: paymentCreatedAt, dbNow: paymentCreatedAt },
        orders: makeLockedOrders(),
      })

      const body = makeWebhookBody()
      const alreadySuccess = await repo.processWebhook({
        body,
        rawBody: JSON.stringify(body),
        prefix: 'DH',
        expireMs,
      })
      expect(alreadySuccess).toEqual({
        status: 'PAYMENT_ALREADY_PROCESSED',
        paymentId: 105,
        currentStatus: PaymentStatus.SUCCESS,
      })

      sharedPaymentRepo.lockPaymentAndOrdersInTx.mockResolvedValueOnce({
        payment: { id: 105, status: PaymentStatus.PENDING, createdAt: paymentCreatedAt, dbNow: paymentCreatedAt },
        orders: [{ id: 10, userId: BUYER_1_ID, shopId: 2, status: OrderStatus.CANCELLED, paymentId: 105 }],
      })
      const noPendingOrders = await repo.processWebhook({
        body,
        rawBody: JSON.stringify(body),
        prefix: 'DH',
        expireMs,
      })
      expect(noPendingOrders).toEqual({
        status: 'PAYMENT_ALREADY_PROCESSED',
        paymentId: 105,
        currentStatus: PaymentStatus.PENDING,
      })
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.order.updateMany).not.toHaveBeenCalled()
    })

    it('enforces Strict Expiry at exact boundary expiresAt (dbNow === createdAt + expireMs) by cancelling full session in the same transaction', async () => {
      const lockedOrders = makeLockedOrders()
      sharedPaymentRepo.lockPaymentAndOrdersInTx.mockResolvedValueOnce({
        payment: { id: 105, status: PaymentStatus.PENDING, createdAt: paymentCreatedAt, dbNow: exactExpiresAt },
        orders: lockedOrders,
      })

      const body = makeWebhookBody()
      const result = await repo.processWebhook({
        body,
        rawBody: JSON.stringify(body),
        prefix: 'DH',
        expireMs,
      })

      expect(result).toEqual({
        status: 'PAYMENT_EXPIRED',
        paymentId: 105,
        cancelledOrderIds: [10, 11],
      })
      expect(sharedPaymentRepo.cancelPaymentSessionInTx).toHaveBeenCalledWith(tx, {
        paymentId: 105,
        lockedOrders,
        actorUserId: null,
      })
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.order.updateMany).not.toHaveBeenCalled()
    })

    it('returns PRICE_NOT_MATCH for both underpayment and overpayment while keeping Payment PENDING', async () => {
      const validNow = new Date(exactExpiresAt.getTime() - 1)
      tx.productSKUSnapshot.findMany.mockResolvedValue([
        { skuPrice: 250_000, quantity: 2 },
        { skuPrice: 175_000, quantity: 1 },
      ])

      for (const wrongAmount of [674_999, 675_001]) {
        sharedPaymentRepo.lockPaymentAndOrdersInTx.mockResolvedValueOnce({
          payment: { id: 105, status: PaymentStatus.PENDING, createdAt: paymentCreatedAt, dbNow: validNow },
          orders: makeLockedOrders(),
        })
        const body = makeWebhookBody({ transferAmount: wrongAmount })
        const result = await repo.processWebhook({
          body,
          rawBody: JSON.stringify(body),
          prefix: 'DH',
          expireMs,
        })

        expect(result).toEqual({
          status: 'PRICE_NOT_MATCH',
          paymentId: 105,
          expectedTotal: 675_000,
          receivedAmount: wrongAmount,
        })
      }

      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.order.updateMany).not.toHaveBeenCalled()
    })

    it('processes payment at boundary expiresAt - 1ms with unified fractional rounding (100.4 + 100.4 -> 201), transitions Payment=SUCCESS & Orders=PENDING_PICKUP, and returns buyerUserId', async () => {
      const oneMsBeforeExpiry = new Date(exactExpiresAt.getTime() - 1)
      sharedPaymentRepo.lockPaymentAndOrdersInTx.mockResolvedValueOnce({
        payment: { id: 105, status: PaymentStatus.PENDING, createdAt: paymentCreatedAt, dbNow: oneMsBeforeExpiry },
        orders: makeLockedOrders(),
      })
      tx.productSKUSnapshot.findMany.mockResolvedValueOnce([
        { skuPrice: 100.4, quantity: 1 },
        { skuPrice: 100.4, quantity: 1 },
      ])

      const body = makeWebhookBody({ transferAmount: 201 })
      const result = await repo.processWebhook({
        body,
        rawBody: JSON.stringify(body),
        prefix: 'DH',
        expireMs,
      })

      expect(result).toEqual({
        status: 'PROCESSED',
        paymentId: 105,
        buyerUserId: BUYER_1_ID,
      })
      expect(tx.productSKUSnapshot.findMany).toHaveBeenCalledWith({
        where: { orderId: { in: [10, 11] } },
        select: { skuPrice: true, quantity: true },
      })
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 105, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.SUCCESS },
      })
      expect(tx.order.updateMany).toHaveBeenCalledWith({
        where: { id: { in: [10, 11] }, status: OrderStatus.PENDING_PAYMENT },
        data: { status: OrderStatus.PENDING_PICKUP },
      })
      expect(sharedPaymentRepo.cancelPaymentSessionInTx).not.toHaveBeenCalled()
    })
  })

  describe('PaymentService.receiver (F3)', () => {
    let service: PaymentService
    let paymentRepo: {
      findDetailById: jest.Mock
      processWebhook: jest.Mock
    }
    let warnSpy: jest.SpyInstance

    const baseBody: WebhookPaymentBodyType = {
      id: 92704,
      gateway: 'Vietcombank',
      transactionDate: '2026-12-11 14:02:37',
      accountNumber: '0123499999',
      code: 'DH105',
      content: 'chuyen tien DH105',
      transferType: 'in',
      transferAmount: 675_000,
      accumulated: 19_077_000,
      subAccount: null,
      referenceCode: 'MBVCB.3278907687',
      description: 'SMS',
    }

    beforeEach(async () => {
      envConfig.PAYMENT_CODE_PREFIX = 'DH'
      envConfig.PAYMENT_EXPIRE_MS = 86_400_000

      paymentRepo = {
        findDetailById: jest.fn(),
        processWebhook: jest.fn(),
      }

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          PaymentService,
          { provide: PaymentRepo, useValue: paymentRepo },
          { provide: SharedUserRepository, useValue: { findUnique: jest.fn() } },
          { provide: SharedRoleRepository, useValue: { getAdminRoleId: jest.fn() } },
        ],
      }).compile()

      service = module.get(PaymentService)
      warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    })

    afterEach(() => {
      warnSpy.mockRestore()
    })

    it('forwards rawBody and dynamic envConfig to PaymentRepo.processWebhook and returns Always-ACK { success: true, status: PROCESSED } without warn log', async () => {
      envConfig.PAYMENT_CODE_PREFIX = 'ORD'
      envConfig.PAYMENT_EXPIRE_MS = 120_000
      paymentRepo.processWebhook.mockResolvedValueOnce({
        status: 'PROCESSED',
        paymentId: 105,
        buyerUserId: BUYER_1_ID,
      })

      const rawBody = JSON.stringify({ ...baseBody, extraField: 'preserved' })
      const response = await service.receiver(baseBody, rawBody)

      expect(paymentRepo.processWebhook).toHaveBeenCalledWith({
        body: baseBody,
        rawBody,
        prefix: 'ORD',
        expireMs: 120_000,
      })
      expect(response).toEqual({
        success: true,
        status: WebhookPaymentStatus.PROCESSED,
        message: expect.any(String) as string,
      })
      expect(warnSpy).not.toHaveBeenCalled()
    })

    it('maps all 7 non-PROCESSED statuses to Always-ACK { success: true, status, message } and logs warn', async () => {
      const cases: Array<{ repoResult: ProcessWebhookResult; expectedStatus: string }> = [
        { repoResult: { status: 'ALREADY_PROCESSED' }, expectedStatus: WebhookPaymentStatus.ALREADY_PROCESSED },
        { repoResult: { status: 'IGNORED_OUTGOING' }, expectedStatus: WebhookPaymentStatus.IGNORED_OUTGOING },
        { repoResult: { status: 'INVALID_PAYMENT_CODE' }, expectedStatus: WebhookPaymentStatus.INVALID_PAYMENT_CODE },
        {
          repoResult: { status: 'PAYMENT_NOT_FOUND', paymentId: 999 },
          expectedStatus: WebhookPaymentStatus.PAYMENT_NOT_FOUND,
        },
        {
          repoResult: { status: 'PAYMENT_ALREADY_PROCESSED', paymentId: 105, currentStatus: PaymentStatus.SUCCESS },
          expectedStatus: WebhookPaymentStatus.PAYMENT_ALREADY_PROCESSED,
        },
        {
          repoResult: { status: 'PRICE_NOT_MATCH', paymentId: 105, expectedTotal: 675_000, receivedAmount: 100_000 },
          expectedStatus: WebhookPaymentStatus.PRICE_NOT_MATCH,
        },
        {
          repoResult: { status: 'PAYMENT_EXPIRED', paymentId: 105, cancelledOrderIds: [10, 11] },
          expectedStatus: WebhookPaymentStatus.PAYMENT_EXPIRED,
        },
      ]

      for (const { repoResult, expectedStatus } of cases) {
        warnSpy.mockClear()
        paymentRepo.processWebhook.mockResolvedValueOnce(repoResult)

        const response = await service.receiver(baseBody)

        expect(response.success).toBe(true)
        expect(response.status).toBe(expectedStatus)
        expect(typeof response.message).toBe('string')
        expect(response.message.length).toBeGreaterThan(0)
        expect(warnSpy).toHaveBeenCalledTimes(1)
      }
    })
  })
})
