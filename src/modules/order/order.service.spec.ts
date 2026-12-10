import { Test, TestingModule } from '@nestjs/testing'
import { OrderStatus } from 'src/shared/constants/order.constant'
import { PaymentStatus } from 'src/shared/constants/payment.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { OrderNotFoundException } from './order.error'
import { OrderRepo } from './order.repo'
import { OrderService } from './order.service'

describe('OrderService & OrderRepo', () => {
  let service: OrderService
  let orderRepo: {
    listByUser: jest.Mock
    findDetailByIdAndUser: jest.Mock
  }

  const fixedDate = new Date('2026-12-10T00:00:00.000Z')

  const makeOrderWithItems = (overrides: Record<string, unknown> = {}) => ({
    id: 100,
    userId: 7,
    status: OrderStatus.PENDING_PAYMENT,
    receiver: {
      name: 'Nguyen Van A',
      phone: '0901234567',
      address: '123 Nguyen Trai, District 1, HCMC',
    },
    shopId: 2,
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
        skuPrice: 250000,
        image: 'https://cdn.example.com/tshirt.png',
        skuValue: 'Red-M',
        skuId: 10,
        orderId: 100,
        quantity: 2,
        productId: 5,
        productTranslations: [
          {
            id: 1,
            name: 'Ao thun',
            description: 'Mo ta',
            languageId: 'vi',
          },
        ],
        createdAt: fixedDate,
      },
    ],
    ...overrides,
  })

  beforeEach(async () => {
    orderRepo = {
      listByUser: jest.fn(),
      findDetailByIdAndUser: jest.fn(),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrderService,
        {
          provide: OrderRepo,
          useValue: orderRepo,
        },
      ],
    }).compile()

    service = module.get<OrderService>(OrderService)
  })

  describe('OrderService.list', () => {
    it('delegates buyer pagination and optional status filter to OrderRepo.listByUser', async () => {
      const expected = {
        data: [makeOrderWithItems()],
        totalItems: 1,
        page: 2,
        limit: 5,
        totalPages: 1,
      }
      orderRepo.listByUser.mockResolvedValue(expected)

      const result = await service.list({
        userId: 7,
        query: { page: 2, limit: 5, status: OrderStatus.PENDING_PAYMENT },
      })

      expect(orderRepo.listByUser).toHaveBeenCalledWith({
        userId: 7,
        page: 2,
        limit: 5,
        status: OrderStatus.PENDING_PAYMENT,
      })
      expect(result).toEqual(expected)
    })
  })

  describe('OrderService.getDetail', () => {
    it('returns order detail when order belongs to the current buyer', async () => {
      const expected = {
        ...makeOrderWithItems(),
        payment: { id: 50, status: PaymentStatus.PENDING, createdAt: fixedDate },
      }
      orderRepo.findDetailByIdAndUser.mockResolvedValue(expected)

      const result = await service.getDetail({ orderId: 100, userId: 7 })

      expect(orderRepo.findDetailByIdAndUser).toHaveBeenCalledWith({ orderId: 100, userId: 7 })
      expect(result).toEqual(expected)
    })

    it('throws 404 OrderNotFoundException when order does not exist or belongs to another buyer', async () => {
      orderRepo.findDetailByIdAndUser.mockResolvedValue(null)

      await expect(service.getDetail({ orderId: 999, userId: 7 })).rejects.toBe(OrderNotFoundException)
    })
  })

  describe('OrderRepo.listByUser', () => {
    let repo: OrderRepo
    let prismaService: {
      order: {
        count: jest.Mock
        findMany: jest.Mock
        findFirst: jest.Mock
      }
    }

    beforeEach(() => {
      prismaService = {
        order: {
          count: jest.fn(),
          findMany: jest.fn(),
          findFirst: jest.fn(),
        },
      }
      repo = new OrderRepo(prismaService as unknown as PrismaService)
    })

    it('queries active buyer orders without status filter using deterministic ordering and ascending snapshot items', async () => {
      const orderRow = makeOrderWithItems()
      prismaService.order.count.mockResolvedValue(11)
      prismaService.order.findMany.mockResolvedValue([orderRow])

      const result = await repo.listByUser({
        userId: 7,
        page: 2,
        limit: 5,
      })

      expect(prismaService.order.count).toHaveBeenCalledWith({
        where: { userId: 7, deletedAt: null },
      })
      expect(prismaService.order.findMany).toHaveBeenCalledWith({
        where: { userId: 7, deletedAt: null },
        include: {
          items: {
            orderBy: { id: 'asc' },
          },
        },
        skip: 5,
        take: 5,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
      expect(result).toEqual({
        data: [orderRow],
        totalItems: 11,
        page: 2,
        limit: 5,
        totalPages: 3,
      })
    })

    it('applies optional status filter and returns totalPages = 0 when empty', async () => {
      prismaService.order.count.mockResolvedValue(0)
      prismaService.order.findMany.mockResolvedValue([])

      const result = await repo.listByUser({
        userId: 7,
        page: 1,
        limit: 10,
        status: OrderStatus.DELIVERED,
      })

      expect(prismaService.order.count).toHaveBeenCalledWith({
        where: { userId: 7, deletedAt: null, status: OrderStatus.DELIVERED },
      })
      expect(prismaService.order.findMany).toHaveBeenCalledWith({
        where: { userId: 7, deletedAt: null, status: OrderStatus.DELIVERED },
        include: {
          items: {
            orderBy: { id: 'asc' },
          },
        },
        skip: 0,
        take: 10,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
      expect(result).toEqual({
        data: [],
        totalItems: 0,
        page: 1,
        limit: 10,
        totalPages: 0,
      })
    })
  })

  describe('OrderRepo.findDetailByIdAndUser', () => {
    let repo: OrderRepo
    let prismaService: {
      order: {
        findFirst: jest.Mock
      }
    }

    beforeEach(() => {
      prismaService = {
        order: {
          findFirst: jest.fn(),
        },
      }
      repo = new OrderRepo(prismaService as unknown as PrismaService)
    })

    it('loads active buyer order detail with ascending items and payment summary only (no Product/SKU JOIN)', async () => {
      const expected = {
        ...makeOrderWithItems(),
        payment: { id: 50, status: PaymentStatus.PENDING, createdAt: fixedDate },
      }
      prismaService.order.findFirst.mockResolvedValue(expected)

      const result = await repo.findDetailByIdAndUser({ orderId: 100, userId: 7 })

      expect(prismaService.order.findFirst).toHaveBeenCalledWith({
        where: {
          id: 100,
          userId: 7,
          deletedAt: null,
        },
        include: {
          items: {
            orderBy: { id: 'asc' },
          },
          payment: {
            select: {
              id: true,
              status: true,
              createdAt: true,
            },
          },
        },
      })
      expect(result).toEqual(expected)
    })

    it('returns null when order does not exist or belongs to another buyer', async () => {
      prismaService.order.findFirst.mockResolvedValue(null)

      const result = await repo.findDetailByIdAndUser({ orderId: 999, userId: 7 })

      expect(result).toBeNull()
    })
  })
})
