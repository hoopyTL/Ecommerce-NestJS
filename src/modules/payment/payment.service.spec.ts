import { Test, TestingModule } from '@nestjs/testing'
import { envConfig } from 'src/shared/config/env.config'
import { OrderStatus } from 'src/shared/constants/order.constant'
import { PaymentStatus } from 'src/shared/constants/payment.constant'
import { ForbiddenAccessException } from 'src/shared/error'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { PrismaService } from 'src/shared/services/prisma.service'
import { PaymentNotFoundException } from './payment.error'
import { PaymentDetailRow, PaymentRepo } from './payment.repo'
import { PaymentService } from './payment.service'

describe('PaymentService & PaymentRepo (F2: getDetail)', () => {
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
      repo = new PaymentRepo(prismaService as unknown as PrismaService)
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
})
