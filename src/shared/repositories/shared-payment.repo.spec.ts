import { Prisma } from '@prisma/client'
import { OrderStatus } from 'src/shared/constants/order.constant'
import { PaymentStatus } from 'src/shared/constants/payment.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { LockedOrderRow, LockedPaymentRow, SharedPaymentRepository } from './shared-payment.repo'

describe('SharedPaymentRepository', () => {
  let repo: SharedPaymentRepository
  let tx: {
    $queryRaw: jest.Mock
    order: {
      updateMany: jest.Mock
    }
    payment: {
      updateMany: jest.Mock
    }
    productSKUSnapshot: {
      findMany: jest.Mock
    }
    sKU: {
      updateMany: jest.Mock
    }
  }
  let transactionMock: jest.Mock

  const createdAt = new Date('2026-12-11T00:00:00.000Z')
  const expireMs = 86_400_000
  const exactExpiresAt = new Date('2026-12-12T00:00:00.000Z')

  const makeLockedPayment = (overrides: Partial<LockedPaymentRow> = {}): LockedPaymentRow => ({
    id: 50,
    status: PaymentStatus.PENDING,
    createdAt,
    dbNow: exactExpiresAt,
    ...overrides,
  })

  const makeLockedOrders = (): LockedOrderRow[] => [
    { id: 101, userId: 7, shopId: 10, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 },
    { id: 102, userId: 7, shopId: 20, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 },
  ]

  beforeEach(() => {
    tx = {
      $queryRaw: jest.fn(),
      order: {
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      payment: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      productSKUSnapshot: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      sKU: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    }
    transactionMock = jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx))
    repo = new SharedPaymentRepository({ $transaction: transactionMock } as unknown as PrismaService)
  })

  describe('lockPaymentAndOrdersInTx', () => {
    it('locks Payment FOR UPDATE with PostgreSQL UTC dbNow before locking active Orders ORDER BY id ASC FOR UPDATE', async () => {
      const paymentRow = makeLockedPayment()
      const orderRows = makeLockedOrders()
      tx.$queryRaw.mockResolvedValueOnce([paymentRow]).mockResolvedValueOnce(orderRows)

      const result = await repo.lockPaymentAndOrdersInTx(tx as unknown as Prisma.TransactionClient, 50)

      expect(result).toEqual({ payment: paymentRow, orders: orderRows })
      expect(tx.$queryRaw).toHaveBeenCalledTimes(2)

      const [paymentSql] = tx.$queryRaw.mock.calls[0] as [TemplateStringsArray]
      const [orderSql] = tx.$queryRaw.mock.calls[1] as [TemplateStringsArray]
      const paymentSqlText = paymentSql.join('')
      const orderSqlText = orderSql.join('')

      expect(paymentSqlText).toContain('"Payment"')
      expect(paymentSqlText).toContain("AT TIME ZONE 'UTC'")
      expect(paymentSqlText).toContain('FOR UPDATE')

      expect(orderSqlText).toContain('"Order"')
      expect(orderSqlText).toContain('"deletedAt" IS NULL')
      expect(orderSqlText).toContain('ORDER BY id ASC FOR UPDATE')
    })

    it('returns { payment: null, orders: [] } without locking Orders when Payment does not exist', async () => {
      tx.$queryRaw.mockResolvedValueOnce([])

      const result = await repo.lockPaymentAndOrdersInTx(tx as unknown as Prisma.TransactionClient, 999)

      expect(result).toEqual({ payment: null, orders: [] })
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1)
    })
  })

  describe('restoreSKUStockInTx', () => {
    it('merges duplicate skuIds, skips null skuId, and increments stock sequentially in skuId ASC order with deletedAt: null', async () => {
      const updateOrder: number[] = []
      tx.sKU.updateMany.mockImplementation((args: { where: { id: number } }) => {
        updateOrder.push(args.where.id)
        return Promise.resolve({ count: 1 })
      })

      await repo.restoreSKUStockInTx(tx as unknown as Prisma.TransactionClient, [
        { skuId: 300, quantity: 2 },
        { skuId: null, quantity: 5 },
        { skuId: 100, quantity: 1 },
        { skuId: 300, quantity: 3 },
        { skuId: 200, quantity: 4 },
      ])

      expect(updateOrder).toEqual([100, 200, 300])
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(1, {
        where: { id: 100, deletedAt: null },
        data: { stock: { increment: 1 } },
      })
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id: 200, deletedAt: null },
        data: { stock: { increment: 4 } },
      })
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(3, {
        where: { id: 300, deletedAt: null },
        data: { stock: { increment: 5 } },
      })
    })

    it('is a no-op when snapshot list is empty or all skuIds are null', async () => {
      await repo.restoreSKUStockInTx(tx as unknown as Prisma.TransactionClient, [
        { skuId: null, quantity: 2 },
        { skuId: null, quantity: 1 },
      ])

      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })
  })

  describe('cancelPaymentSessionInTx', () => {
    it('cancels only PENDING_PAYMENT orders, guards Payment PENDING -> FAILED, restores SKU stock in skuId ASC, and supports actorUserId: null', async () => {
      const mixedOrders: LockedOrderRow[] = [
        { id: 101, userId: 7, shopId: 10, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 },
        { id: 102, userId: 7, shopId: 20, status: OrderStatus.CANCELLED, paymentId: 50 },
        { id: 103, userId: 7, shopId: 30, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 },
      ]
      tx.productSKUSnapshot.findMany.mockResolvedValueOnce([
        { skuId: 250, quantity: 2 },
        { skuId: 150, quantity: 1 },
        { skuId: null, quantity: 3 },
      ])

      const cancelledIds = await repo.cancelPaymentSessionInTx(tx as unknown as Prisma.TransactionClient, {
        paymentId: 50,
        lockedOrders: mixedOrders,
        actorUserId: null,
      })

      expect(cancelledIds).toEqual([101, 103])
      expect(tx.order.updateMany).toHaveBeenCalledWith({
        where: { id: { in: [101, 103] } },
        data: { status: OrderStatus.CANCELLED, updatedById: null },
      })
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 50, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.FAILED },
      })
      expect(tx.productSKUSnapshot.findMany).toHaveBeenCalledWith({
        where: { orderId: { in: [101, 103] } },
        select: { skuId: true, quantity: true },
      })
      expect(tx.sKU.updateMany).toHaveBeenCalledTimes(2)
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(1, {
        where: { id: 150, deletedAt: null },
        data: { stock: { increment: 1 } },
      })
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id: 250, deletedAt: null },
        data: { stock: { increment: 2 } },
      })
    })

    it('still transitions PENDING payment to FAILED and skips order/snapshot queries when no order is PENDING_PAYMENT', async () => {
      const cancelledIds = await repo.cancelPaymentSessionInTx(tx as unknown as Prisma.TransactionClient, {
        paymentId: 50,
        lockedOrders: [{ id: 101, userId: 7, shopId: 10, status: OrderStatus.CANCELLED, paymentId: 50 }],
        actorUserId: 7,
      })

      expect(cancelledIds).toEqual([])
      expect(tx.order.updateMany).not.toHaveBeenCalled()
      expect(tx.productSKUSnapshot.findMany).not.toHaveBeenCalled()
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 50, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.FAILED },
      })
    })
  })

  describe('cancelExpiredPayment', () => {
    it('returns SKIPPED(NOT_FOUND) when payment does not exist', async () => {
      tx.$queryRaw.mockResolvedValueOnce([])

      const result = await repo.cancelExpiredPayment(999, { expireMs })

      expect(result).toEqual({ status: 'SKIPPED', reason: 'NOT_FOUND' })
      expect(tx.order.updateMany).not.toHaveBeenCalled()
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
    })

    it('returns SKIPPED(NOT_PENDING) for SUCCESS or FAILED payments (idempotent)', async () => {
      for (const status of [PaymentStatus.SUCCESS, PaymentStatus.FAILED]) {
        tx.$queryRaw.mockResolvedValueOnce([makeLockedPayment({ status })]).mockResolvedValueOnce(makeLockedOrders())

        const result = await repo.cancelExpiredPayment(50, { expireMs })

        expect(result).toEqual({ status: 'SKIPPED', reason: 'NOT_PENDING' })
      }
      expect(tx.order.updateMany).not.toHaveBeenCalled()
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('returns NOT_EXPIRED with remainingMs = 1 at exact boundary expiresAt - 1ms (using PostgreSQL dbNow)', async () => {
      const oneMsBefore = new Date(exactExpiresAt.getTime() - 1)
      tx.$queryRaw
        .mockResolvedValueOnce([makeLockedPayment({ dbNow: oneMsBefore })])
        .mockResolvedValueOnce(makeLockedOrders())

      const result = await repo.cancelExpiredPayment(50, { expireMs })

      expect(result).toEqual({
        status: 'NOT_EXPIRED',
        paymentId: 50,
        expiresAt: exactExpiresAt,
        remainingMs: 1,
      })
      expect(tx.order.updateMany).not.toHaveBeenCalled()
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('cancels full session with actorUserId = null at exact boundary expiresAt (dbNow === createdAt + expireMs)', async () => {
      tx.$queryRaw
        .mockResolvedValueOnce([makeLockedPayment({ dbNow: exactExpiresAt })])
        .mockResolvedValueOnce(makeLockedOrders())
      tx.productSKUSnapshot.findMany.mockResolvedValueOnce([{ skuId: 200, quantity: 2 }])

      const result = await repo.cancelExpiredPayment(50, { expireMs })

      expect(result).toEqual({
        status: 'CANCELLED',
        paymentId: 50,
        cancelledOrderIds: [101, 102],
      })
      expect(tx.order.updateMany).toHaveBeenCalledWith({
        where: { id: { in: [101, 102] } },
        data: { status: OrderStatus.CANCELLED, updatedById: null },
      })
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 50, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.FAILED },
      })
      expect(tx.sKU.updateMany).toHaveBeenCalledWith({
        where: { id: 200, deletedAt: null },
        data: { stock: { increment: 2 } },
      })
    })

    it('uses explicit options.now override when supplied (for deterministic unit testing)', async () => {
      const fiveSecondsBefore = new Date(exactExpiresAt.getTime() - 5_000)
      tx.$queryRaw
        .mockResolvedValueOnce([makeLockedPayment({ dbNow: new Date('2026-12-20T00:00:00.000Z') })])
        .mockResolvedValueOnce(makeLockedOrders())

      const result = await repo.cancelExpiredPayment(50, { expireMs, now: fiveSecondsBefore })

      expect(result).toEqual({
        status: 'NOT_EXPIRED',
        paymentId: 50,
        expiresAt: exactExpiresAt,
        remainingMs: 5_000,
      })
    })
  })
})
