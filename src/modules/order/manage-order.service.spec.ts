import { Logger } from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'
import { Queue } from 'bullmq'
import { CancelPaymentJobPayload, PaymentProducer } from 'src/modules/payment/payment.producer'
import { OrderStatus } from 'src/shared/constants/order.constant'
import { PaymentStatus } from 'src/shared/constants/payment.constant'
import { ForbiddenAccessException } from 'src/shared/error'
import { SharedPaymentRepository } from 'src/shared/repositories/shared-payment.repo'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { PrismaService } from 'src/shared/services/prisma.service'
import { ManageOrderService } from './manage-order.service'
import { InvalidOrderStatusTransitionException, OrderNotFoundException } from './order.error'
import { OrderRepo } from './order.repo'

describe('ManageOrderService & OrderRepo (Manage Paths)', () => {
  let service: ManageOrderService
  let orderRepo: {
    listForManage: jest.Mock
    findDetailByIdForManage: jest.Mock
    updateStatus: jest.Mock
  }
  let paymentProducer: {
    addCancelPaymentJob: jest.Mock
    removeCancelPaymentJob: jest.Mock
  }
  let sharedUserRepository: {
    findUnique: jest.Mock
  }
  let sharedRoleRepository: {
    getAdminRoleId: jest.Mock
  }

  const ADMIN_ROLE_ID = 1
  const SELLER_ROLE_ID = 3
  const ADMIN_USER_ID = 1
  const SELLER_A_ID = 10
  const SELLER_B_ID = 20

  const fixedDate = new Date('2026-12-10T00:00:00.000Z')
  const validReceiver = {
    name: 'Nguyen Van A',
    phone: '0901234567',
    address: '123 Nguyen Trai, District 1, HCMC',
  }

  const makeOrderWithItems = (overrides: Record<string, unknown> = {}) => ({
    id: 101,
    userId: 7,
    status: OrderStatus.PENDING_PICKUP,
    receiver: validReceiver,
    shopId: SELLER_A_ID,
    paymentId: 50,
    createdById: 7,
    updatedById: null,
    deletedById: null,
    deletedAt: null,
    createdAt: fixedDate,
    updatedAt: fixedDate,
    items: [
      {
        id: 201,
        productName: 'T-Shirt',
        skuPrice: 250_000,
        image: 'https://cdn.example.com/tshirt.png',
        skuValue: 'Red-M',
        skuId: 200,
        orderId: 101,
        quantity: 2,
        productId: 5,
        productTranslations: [{ id: 1, name: 'Ao thun', description: 'Mo ta', languageId: 'vi' }],
        createdAt: fixedDate,
      },
      {
        id: 202,
        productName: 'Cap',
        skuPrice: 99_000,
        image: 'https://cdn.example.com/cap.png',
        skuValue: 'Black',
        skuId: 100,
        orderId: 101,
        quantity: 1,
        productId: 6,
        productTranslations: [{ id: 2, name: 'Mu luoi trai', description: 'Mo ta', languageId: 'vi' }],
        createdAt: fixedDate,
      },
    ],
    ...overrides,
  })

  beforeEach(async () => {
    orderRepo = {
      listForManage: jest.fn(),
      findDetailByIdForManage: jest.fn(),
      updateStatus: jest.fn(),
    }
    paymentProducer = {
      addCancelPaymentJob: jest.fn().mockResolvedValue(undefined),
      removeCancelPaymentJob: jest.fn().mockResolvedValue(undefined),
    }
    sharedUserRepository = {
      findUnique: jest.fn(),
    }
    sharedRoleRepository = {
      getAdminRoleId: jest.fn().mockResolvedValue(ADMIN_ROLE_ID),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ManageOrderService,
        { provide: OrderRepo, useValue: orderRepo },
        { provide: PaymentProducer, useValue: paymentProducer },
        { provide: SharedUserRepository, useValue: sharedUserRepository },
        { provide: SharedRoleRepository, useValue: sharedRoleRepository },
      ],
    }).compile()

    service = module.get<ManageOrderService>(ManageOrderService)
  })

  describe('ManageOrderService.list', () => {
    it('allows ADMIN (verified live in DB) to filter freely by shopId, userId, and status', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
      const expected = { data: [makeOrderWithItems()], totalItems: 1, page: 1, limit: 10, totalPages: 1 }
      orderRepo.listForManage.mockResolvedValue(expected)

      const result = await service.list({
        actorUserId: ADMIN_USER_ID,
        query: { page: 1, limit: 10, shopId: SELLER_B_ID, userId: 7, status: OrderStatus.PENDING_PICKUP },
      })

      expect(orderRepo.listForManage).toHaveBeenCalledWith({
        page: 1,
        limit: 10,
        shopId: SELLER_B_ID,
        userId: 7,
        status: OrderStatus.PENDING_PICKUP,
      })
      expect(result).toEqual(expected)
    })

    it('forces shopId = actorUserId for SELLER when shopId query is omitted', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      const expected = { data: [], totalItems: 0, page: 1, limit: 10, totalPages: 0 }
      orderRepo.listForManage.mockResolvedValue(expected)

      const result = await service.list({
        actorUserId: SELLER_A_ID,
        query: { page: 1, limit: 10, userId: 7, status: OrderStatus.DELIVERED },
      })

      expect(orderRepo.listForManage).toHaveBeenCalledWith({
        page: 1,
        limit: 10,
        shopId: SELLER_A_ID,
        userId: 7,
        status: OrderStatus.DELIVERED,
      })
      expect(result).toEqual(expected)
    })

    it('allows SELLER to explicitly pass their own shopId', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      orderRepo.listForManage.mockResolvedValue({ data: [], totalItems: 0, page: 1, limit: 10, totalPages: 0 })

      await service.list({
        actorUserId: SELLER_A_ID,
        query: { page: 1, limit: 10, shopId: SELLER_A_ID },
      })

      expect(orderRepo.listForManage).toHaveBeenCalledWith({
        page: 1,
        limit: 10,
        shopId: SELLER_A_ID,
        userId: undefined,
        status: undefined,
      })
    })

    it('throws 403 ForbiddenAccessException when SELLER passes another shopId or when live actor user is missing', async () => {
      sharedUserRepository.findUnique.mockResolvedValueOnce({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      await expect(
        service.list({ actorUserId: SELLER_A_ID, query: { page: 1, limit: 10, shopId: SELLER_B_ID } }),
      ).rejects.toBe(ForbiddenAccessException)

      sharedUserRepository.findUnique.mockResolvedValueOnce(null)
      await expect(service.list({ actorUserId: 999, query: { page: 1, limit: 10 } })).rejects.toBe(
        ForbiddenAccessException,
      )
      expect(orderRepo.listForManage).not.toHaveBeenCalled()
    })
  })

  describe('ManageOrderService.getDetail', () => {
    it('returns order detail when SELLER owns order.shopId', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      const expected = {
        ...makeOrderWithItems({ shopId: SELLER_A_ID }),
        payment: { id: 50, status: PaymentStatus.SUCCESS, createdAt: fixedDate },
      }
      orderRepo.findDetailByIdForManage.mockResolvedValue(expected)

      const result = await service.getDetail({ orderId: 101, actorUserId: SELLER_A_ID })

      expect(orderRepo.findDetailByIdForManage).toHaveBeenCalledWith({ orderId: 101 })
      expect(result).toEqual(expected)
    })

    it('throws 404 OrderNotFoundException (anti-enumeration) when SELLER accesses another shop order', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      orderRepo.findDetailByIdForManage.mockResolvedValue({
        ...makeOrderWithItems({ shopId: SELLER_B_ID }),
        payment: { id: 50, status: PaymentStatus.SUCCESS, createdAt: fixedDate },
      })

      await expect(service.getDetail({ orderId: 101, actorUserId: SELLER_A_ID })).rejects.toBe(OrderNotFoundException)
    })

    it('blocks SELLER with 404 OrderNotFoundException on orphan order (shopId === null) while allowing ADMIN', async () => {
      const orphanOrder = {
        ...makeOrderWithItems({ shopId: null }),
        payment: { id: 50, status: PaymentStatus.SUCCESS, createdAt: fixedDate },
      }
      orderRepo.findDetailByIdForManage.mockResolvedValue(orphanOrder)

      sharedUserRepository.findUnique.mockResolvedValueOnce({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      await expect(service.getDetail({ orderId: 101, actorUserId: SELLER_A_ID })).rejects.toBe(OrderNotFoundException)

      sharedUserRepository.findUnique.mockResolvedValueOnce({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
      await expect(service.getDetail({ orderId: 101, actorUserId: ADMIN_USER_ID })).resolves.toEqual(orphanOrder)
    })

    it('throws 404 OrderNotFoundException when order does not exist', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
      orderRepo.findDetailByIdForManage.mockResolvedValue(null)

      await expect(service.getDetail({ orderId: 999, actorUserId: ADMIN_USER_ID })).rejects.toBe(OrderNotFoundException)
    })
  })

  describe('ManageOrderService.updateStatus', () => {
    it('passes live DB isAdmin flag to OrderRepo.updateStatus and returns updated OrderWithItems', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
      const updated = makeOrderWithItems({ status: OrderStatus.PENDING_DELIVERY, updatedById: ADMIN_USER_ID })
      orderRepo.updateStatus.mockResolvedValue({ status: 'OK', data: updated })

      const result = await service.updateStatus({
        orderId: 101,
        status: OrderStatus.PENDING_DELIVERY,
        actorUserId: ADMIN_USER_ID,
      })

      expect(orderRepo.updateStatus).toHaveBeenCalledWith({
        orderId: 101,
        targetStatus: OrderStatus.PENDING_DELIVERY,
        actorUserId: ADMIN_USER_ID,
        isAdmin: true,
      })
      expect(paymentProducer.removeCancelPaymentJob).not.toHaveBeenCalled()
      expect(paymentProducer.addCancelPaymentJob).not.toHaveBeenCalled()
      expect(result).toEqual(updated)
    })

    it('removes delayed payment cancel job ONLY when Admin cancels a PENDING_PAYMENT session (cancelledPaymentSession === true)', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
      const cancelled = makeOrderWithItems({ status: OrderStatus.CANCELLED, paymentId: 88, updatedById: ADMIN_USER_ID })
      orderRepo.updateStatus.mockResolvedValue({ status: 'OK', data: cancelled, cancelledPaymentSession: true })

      const result = await service.updateStatus({
        orderId: 101,
        status: OrderStatus.CANCELLED,
        actorUserId: ADMIN_USER_ID,
      })

      expect(paymentProducer.removeCancelPaymentJob).toHaveBeenCalledTimes(1)
      expect(paymentProducer.removeCancelPaymentJob).toHaveBeenCalledWith(88)
      expect(paymentProducer.addCancelPaymentJob).not.toHaveBeenCalled()
      expect(result).toEqual(cancelled)
    })

    it('does NOT call removeCancelPaymentJob when cancelling a PENDING_PICKUP order (cancelledPaymentSession is falsy)', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      const cancelled = makeOrderWithItems({ status: OrderStatus.CANCELLED, paymentId: 88, updatedById: SELLER_A_ID })
      orderRepo.updateStatus.mockResolvedValue({ status: 'OK', data: cancelled })

      await service.updateStatus({
        orderId: 101,
        status: OrderStatus.CANCELLED,
        actorUserId: SELLER_A_ID,
      })

      expect(paymentProducer.removeCancelPaymentJob).not.toHaveBeenCalled()
    })

    it('still succeeds (Dual-Write Strategy C best-effort) when Redis fails during Admin PENDING_PAYMENT cancel', async () => {
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
      const failingQueue = {
        remove: jest.fn().mockRejectedValue(new Error('Redis down')),
      } as unknown as Queue<CancelPaymentJobPayload>
      const realProducer = new PaymentProducer(failingQueue)
      const serviceWithRealProducer = new ManageOrderService(
        orderRepo as unknown as OrderRepo,
        realProducer,
        sharedUserRepository as unknown as SharedUserRepository,
        sharedRoleRepository as unknown as SharedRoleRepository,
      )
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
      const cancelled = makeOrderWithItems({ status: OrderStatus.CANCELLED, paymentId: 88, updatedById: ADMIN_USER_ID })
      orderRepo.updateStatus.mockResolvedValue({ status: 'OK', data: cancelled, cancelledPaymentSession: true })

      try {
        await expect(
          serviceWithRealProducer.updateStatus({
            orderId: 101,
            status: OrderStatus.CANCELLED,
            actorUserId: ADMIN_USER_ID,
          }),
        ).resolves.toEqual(cancelled)
        expect(errorSpy).toHaveBeenCalledTimes(1)
      } finally {
        errorSpy.mockRestore()
      }
    })

    it('maps ORDER_NOT_FOUND to 404 OrderNotFoundException', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      orderRepo.updateStatus.mockResolvedValue({ status: 'ORDER_NOT_FOUND' })

      await expect(
        service.updateStatus({ orderId: 999, status: OrderStatus.PENDING_DELIVERY, actorUserId: SELLER_A_ID }),
      ).rejects.toBe(OrderNotFoundException)
    })

    it('maps INVALID_STATUS_TRANSITION to 400 InvalidOrderStatusTransitionException', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      orderRepo.updateStatus.mockResolvedValue({ status: 'INVALID_STATUS_TRANSITION' })

      await expect(
        service.updateStatus({ orderId: 101, status: OrderStatus.PENDING_PICKUP, actorUserId: SELLER_A_ID }),
      ).rejects.toBe(InvalidOrderStatusTransitionException)
    })

    it('maps FORBIDDEN_PENDING_PAYMENT_CANCEL to 403 ForbiddenAccessException', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      orderRepo.updateStatus.mockResolvedValue({ status: 'FORBIDDEN_PENDING_PAYMENT_CANCEL' })

      await expect(
        service.updateStatus({ orderId: 101, status: OrderStatus.CANCELLED, actorUserId: SELLER_A_ID }),
      ).rejects.toBe(ForbiddenAccessException)
    })
  })

  describe('OrderRepo manage queries & updateStatus', () => {
    let repo: OrderRepo
    let prismaService: {
      order: {
        count: jest.Mock
        findMany: jest.Mock
        findFirst: jest.Mock
      }
      $transaction: jest.Mock
    }
    let tx: {
      $queryRaw: jest.Mock
      order: {
        findFirst: jest.Mock
        update: jest.Mock
        updateMany: jest.Mock
        findMany: jest.Mock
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

    beforeEach(() => {
      tx = {
        $queryRaw: jest.fn(),
        order: {
          findFirst: jest.fn(),
          update: jest.fn(),
          updateMany: jest.fn().mockResolvedValue({ count: 2 }),
          findMany: jest.fn(),
        },
        payment: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        productSKUSnapshot: {
          findMany: jest.fn(),
        },
        sKU: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
      }
      prismaService = {
        order: {
          count: jest.fn(),
          findMany: jest.fn(),
          findFirst: jest.fn(),
        },
        $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
      }
      const prisma = prismaService as unknown as PrismaService
      repo = new OrderRepo(prisma, new SharedPaymentRepository(prisma))
    })

    it('listForManage builds optional shopId/userId/status filters with deterministic ordering and ascending snapshot items', async () => {
      const row = makeOrderWithItems()
      prismaService.order.count.mockResolvedValue(1)
      prismaService.order.findMany.mockResolvedValue([row])

      const result = await repo.listForManage({
        page: 1,
        limit: 10,
        shopId: SELLER_A_ID,
        userId: 7,
        status: OrderStatus.PENDING_PICKUP,
      })

      const expectedWhere = {
        deletedAt: null,
        shopId: SELLER_A_ID,
        userId: 7,
        status: OrderStatus.PENDING_PICKUP,
      }
      expect(prismaService.order.count).toHaveBeenCalledWith({ where: expectedWhere })
      expect(prismaService.order.findMany).toHaveBeenCalledWith({
        where: expectedWhere,
        include: { items: { orderBy: { id: 'asc' } } },
        skip: 0,
        take: 10,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
      expect(result).toEqual({ data: [row], totalItems: 1, page: 1, limit: 10, totalPages: 1 })
    })

    it('findDetailByIdForManage loads active order with ascending snapshot items and payment summary only', async () => {
      const expected = {
        ...makeOrderWithItems(),
        payment: { id: 50, status: PaymentStatus.SUCCESS, createdAt: fixedDate },
      }
      prismaService.order.findFirst.mockResolvedValue(expected)

      const result = await repo.findDetailByIdForManage({ orderId: 101 })

      expect(prismaService.order.findFirst).toHaveBeenCalledWith({
        where: { id: 101, deletedAt: null },
        include: {
          items: { orderBy: { id: 'asc' } },
          payment: { select: { id: true, status: true, createdAt: true } },
        },
      })
      expect(result).toEqual(expected)
    })

    it('locks single Order FOR UPDATE for non-cancel valid transitions and does NOT restore stock on DELIVERED -> RETURNED', async () => {
      const transitions = [
        { from: OrderStatus.PENDING_PICKUP, to: OrderStatus.PENDING_DELIVERY },
        { from: OrderStatus.PENDING_DELIVERY, to: OrderStatus.DELIVERED },
        { from: OrderStatus.DELIVERED, to: OrderStatus.RETURNED },
      ]

      for (const { from, to } of transitions) {
        tx.$queryRaw.mockResolvedValueOnce([{ id: 101, userId: 7, shopId: SELLER_A_ID, status: from, paymentId: 50 }])
        const updatedRow = makeOrderWithItems({ status: to, updatedById: SELLER_A_ID })
        tx.order.update.mockResolvedValueOnce(updatedRow)

        const result = await repo.updateStatus({
          orderId: 101,
          targetStatus: to,
          actorUserId: SELLER_A_ID,
          isAdmin: false,
        })

        expect(result).toEqual({ status: 'OK', data: updatedRow })
        expect(tx.order.update).toHaveBeenLastCalledWith({
          where: { id: 101 },
          data: { status: to, updatedById: SELLER_A_ID },
          include: { items: { orderBy: { id: 'asc' } } },
        })
      }

      const [lockSql] = tx.$queryRaw.mock.calls[0] as [TemplateStringsArray]
      expect(lockSql.join('')).toContain('"Order"')
      expect(lockSql.join('')).toContain('FOR UPDATE')
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('rejects manual PENDING_PAYMENT -> PENDING_PICKUP and terminal transitions with INVALID_STATUS_TRANSITION, and enforces Ownership 404 before Matrix 400', async () => {
      // Wrong shop or shopId === null for non-admin -> 404 ORDER_NOT_FOUND even when transition is invalid
      tx.$queryRaw.mockResolvedValueOnce([
        { id: 101, userId: 7, shopId: null, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 },
      ])
      expect(
        await repo.updateStatus({
          orderId: 101,
          targetStatus: OrderStatus.PENDING_PICKUP,
          actorUserId: SELLER_A_ID,
          isAdmin: false,
        }),
      ).toEqual({ status: 'ORDER_NOT_FOUND' })

      // Valid owner, invalid transitions (including manual PENDING_PAYMENT -> PENDING_PICKUP & terminal states)
      const invalidCases = [
        { from: OrderStatus.PENDING_PAYMENT, to: OrderStatus.PENDING_PICKUP },
        { from: OrderStatus.DELIVERED, to: OrderStatus.PENDING_PICKUP },
        { from: OrderStatus.CANCELLED, to: OrderStatus.PENDING_DELIVERY },
        { from: OrderStatus.RETURNED, to: OrderStatus.DELIVERED },
      ]
      for (const { from, to } of invalidCases) {
        tx.$queryRaw.mockResolvedValueOnce([{ id: 101, userId: 7, shopId: SELLER_A_ID, status: from, paymentId: 50 }])
        expect(
          await repo.updateStatus({
            orderId: 101,
            targetStatus: to,
            actorUserId: SELLER_A_ID,
            isAdmin: false,
          }),
        ).toEqual({ status: 'INVALID_STATUS_TRANSITION' })
      }
      expect(tx.order.update).not.toHaveBeenCalled()
    })

    it('filters early ownership BEFORE Payment FOR UPDATE on CANCELLED branch to prevent Seller Lock-Contention DoS', async () => {
      tx.order.findFirst.mockResolvedValue(null)

      const result = await repo.updateStatus({
        orderId: 101,
        targetStatus: OrderStatus.CANCELLED,
        actorUserId: SELLER_A_ID,
        isAdmin: false,
      })

      expect(tx.order.findFirst).toHaveBeenCalledWith({
        where: { id: 101, deletedAt: null, shopId: SELLER_A_ID },
        select: { id: true, paymentId: true },
      })
      expect(result).toEqual({ status: 'ORDER_NOT_FOUND' })
      expect(tx.$queryRaw).not.toHaveBeenCalled()
      expect(tx.order.updateMany).not.toHaveBeenCalled()
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
    })

    it('enforces strict 3-step check inside lock on CANCELLED branch: (1) Owner 404 -> (2) Matrix 400 -> (3) Admin-only PENDING_PAYMENT 403', async () => {
      // (2) Seller owns DELIVERED order -> CANCELLED must return INVALID_STATUS_TRANSITION (400), NOT 403
      tx.order.findFirst.mockResolvedValueOnce({ id: 101, paymentId: 50 })
      tx.$queryRaw
        .mockResolvedValueOnce([{ id: 50, status: PaymentStatus.SUCCESS }])
        .mockResolvedValueOnce([
          { id: 101, userId: 7, shopId: SELLER_A_ID, status: OrderStatus.DELIVERED, paymentId: 50 },
        ])
      expect(
        await repo.updateStatus({
          orderId: 101,
          targetStatus: OrderStatus.CANCELLED,
          actorUserId: SELLER_A_ID,
          isAdmin: false,
        }),
      ).toEqual({ status: 'INVALID_STATUS_TRANSITION' })

      // (3) Seller owns PENDING_PAYMENT order -> CANCELLED must return FORBIDDEN_PENDING_PAYMENT_CANCEL (403)
      tx.order.findFirst.mockResolvedValueOnce({ id: 101, paymentId: 50 })
      tx.$queryRaw
        .mockResolvedValueOnce([{ id: 50, status: PaymentStatus.PENDING }])
        .mockResolvedValueOnce([
          { id: 101, userId: 7, shopId: SELLER_A_ID, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 },
        ])
      expect(
        await repo.updateStatus({
          orderId: 101,
          targetStatus: OrderStatus.CANCELLED,
          actorUserId: SELLER_A_ID,
          isAdmin: false,
        }),
      ).toEqual({ status: 'FORBIDDEN_PENDING_PAYMENT_CANCEL' })

      expect(tx.order.update).not.toHaveBeenCalled()
      expect(tx.order.updateMany).not.toHaveBeenCalled()
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('cancels full payment session (Option B) when ADMIN transitions PENDING_PAYMENT -> CANCELLED and returns only target OrderWithItems', async () => {
      tx.order.findFirst.mockResolvedValue({ id: 101, paymentId: 50 })
      tx.$queryRaw.mockResolvedValueOnce([{ id: 50, status: PaymentStatus.PENDING }]).mockResolvedValueOnce([
        { id: 101, userId: 7, shopId: null, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 },
        { id: 102, userId: 7, shopId: SELLER_B_ID, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 },
      ])
      tx.productSKUSnapshot.findMany.mockResolvedValue([
        { skuId: 200, quantity: 2 },
        { skuId: 100, quantity: 1 },
      ])
      const cancelled101 = makeOrderWithItems({
        id: 101,
        shopId: null,
        status: OrderStatus.CANCELLED,
        updatedById: ADMIN_USER_ID,
      })
      const cancelled102 = makeOrderWithItems({
        id: 102,
        shopId: SELLER_B_ID,
        status: OrderStatus.CANCELLED,
        updatedById: ADMIN_USER_ID,
      })
      tx.order.findMany.mockResolvedValue([cancelled101, cancelled102])

      const result = await repo.updateStatus({
        orderId: 101,
        targetStatus: OrderStatus.CANCELLED,
        actorUserId: ADMIN_USER_ID,
        isAdmin: true,
      })

      expect(tx.order.findFirst).toHaveBeenCalledWith({
        where: { id: 101, deletedAt: null },
        select: { id: true, paymentId: true },
      })
      expect(tx.order.updateMany).toHaveBeenCalledWith({
        where: { id: { in: [101, 102] } },
        data: { status: OrderStatus.CANCELLED, updatedById: ADMIN_USER_ID },
      })
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 50, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.FAILED },
      })
      expect(tx.sKU.updateMany).toHaveBeenCalledTimes(2)
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(1, {
        where: { id: 100, deletedAt: null },
        data: { stock: { increment: 1 } },
      })
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id: 200, deletedAt: null },
        data: { stock: { increment: 2 } },
      })
      expect(result).toEqual({ status: 'OK', data: cancelled101, cancelledPaymentSession: true })
    })

    it('cancels ONLY target order and restores its stock in skuId ASC without touching Payment when SELLER transitions PENDING_PICKUP -> CANCELLED', async () => {
      tx.order.findFirst.mockResolvedValue({ id: 101, paymentId: 50 })
      tx.$queryRaw.mockResolvedValueOnce([{ id: 50, status: PaymentStatus.SUCCESS }]).mockResolvedValueOnce([
        { id: 101, userId: 7, shopId: SELLER_A_ID, status: OrderStatus.PENDING_PICKUP, paymentId: 50 },
        { id: 102, userId: 7, shopId: SELLER_B_ID, status: OrderStatus.PENDING_PICKUP, paymentId: 50 },
      ])
      const cancelled101 = makeOrderWithItems({
        id: 101,
        shopId: SELLER_A_ID,
        status: OrderStatus.CANCELLED,
        updatedById: SELLER_A_ID,
      })
      tx.order.update.mockResolvedValue(cancelled101)

      const result = await repo.updateStatus({
        orderId: 101,
        targetStatus: OrderStatus.CANCELLED,
        actorUserId: SELLER_A_ID,
        isAdmin: false,
      })

      expect(tx.order.update).toHaveBeenCalledWith({
        where: { id: 101 },
        data: { status: OrderStatus.CANCELLED, updatedById: SELLER_A_ID },
        include: { items: { orderBy: { id: 'asc' } } },
      })
      expect(tx.order.updateMany).not.toHaveBeenCalled()
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.sKU.updateMany).toHaveBeenCalledTimes(2)
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(1, {
        where: { id: 100, deletedAt: null },
        data: { stock: { increment: 1 } },
      })
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id: 200, deletedAt: null },
        data: { stock: { increment: 2 } },
      })
      expect(result).toEqual({ status: 'OK', data: cancelled101 })
    })
  })
})
