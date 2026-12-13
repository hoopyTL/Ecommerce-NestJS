import { HttpException, Logger } from '@nestjs/common'
import { Queue } from 'bullmq'
import { Prisma } from '@prisma/client'
import { Test, TestingModule } from '@nestjs/testing'
import { CART_MUTATION_LOCK_NAMESPACE } from 'src/modules/cart/cart.repo'
import { CancelPaymentJobPayload, PaymentProducer } from 'src/modules/payment/payment.producer'
import { UserStatus } from 'src/shared/constants/auth.constant'
import { OrderStatus } from 'src/shared/constants/order.constant'
import { PaymentStatus } from 'src/shared/constants/payment.constant'
import { SharedPaymentRepository } from 'src/shared/repositories/shared-payment.repo'
import { PrismaService } from 'src/shared/services/prisma.service'
import {
  CannotCancelOrderException,
  CannotOrderOwnProductException,
  NotFoundCartItemException,
  NotFoundProductException,
  NotFoundSKUException,
  OrderNotFoundException,
  OutOfStockSKUException,
  ShopNotAvailableException,
  SKUNotBelongToShopException,
} from './order.error'
import { CreateOrderBodyType } from './order.model'
import { CreateOrderFailureStatus, OrderRepo } from './order.repo'
import { OrderService } from './order.service'

describe('OrderService & OrderRepo', () => {
  let service: OrderService
  let orderRepo: {
    listByUser: jest.Mock
    findDetailByIdAndUser: jest.Mock
    create: jest.Mock
    cancelByBuyer: jest.Mock
  }
  let paymentProducer: {
    addCancelPaymentJob: jest.Mock
    removeCancelPaymentJob: jest.Mock
  }

  const fixedDate = new Date('2026-12-10T00:00:00.000Z')
  const pastDate = new Date('2026-12-01T00:00:00.000Z')
  const futureDate = new Date('2099-01-01T00:00:00.000Z')

  const validReceiver = {
    name: 'Nguyen Van A',
    phone: '0901234567',
    address: '123 Nguyen Trai, District 1, HCMC',
  }

  const makeOrderWithItems = (overrides: Record<string, unknown> = {}) => ({
    id: 100,
    userId: 7,
    status: OrderStatus.PENDING_PAYMENT,
    receiver: validReceiver,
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

  const makeCheckoutCartItem = (params: {
    id: number
    skuId: number
    quantity: number
    productId: number
    shopId: number
    skuDeletedAt?: Date | null
    productDeletedAt?: Date | null
    publishedAt?: Date | null
    shopDeletedAt?: Date | null
    shopStatus?: string
    price?: number
    skuValue?: string
  }) => ({
    id: params.id,
    userId: 7,
    skuId: params.skuId,
    quantity: params.quantity,
    sku: {
      id: params.skuId,
      value: params.skuValue ?? `SKU-${params.skuId}`,
      price: params.price ?? 100_000,
      stock: 10,
      image: `https://cdn.example.com/sku-${params.skuId}.png`,
      productId: params.productId,
      deletedAt: params.skuDeletedAt ?? null,
      product: {
        id: params.productId,
        name: `Product ${params.productId}`,
        deletedAt: params.productDeletedAt ?? null,
        publishedAt: params.publishedAt === undefined ? pastDate : params.publishedAt,
        createdById: params.shopId,
        createdBy: {
          id: params.shopId,
          deletedAt: params.shopDeletedAt ?? null,
          status: params.shopStatus ?? UserStatus.ACTIVE,
        },
        productTranslations: [
          {
            id: params.productId * 10 + 1,
            name: `Ten SP ${params.productId}`,
            description: `Mo ta ${params.productId}`,
            languageId: 'vi',
          },
        ],
      },
    },
  })

  const makePrismaKnownError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError(`Prisma error ${code}`, {
      code,
      clientVersion: '6.19.3',
    })

  beforeEach(async () => {
    orderRepo = {
      listByUser: jest.fn(),
      findDetailByIdAndUser: jest.fn(),
      create: jest.fn(),
      cancelByBuyer: jest.fn(),
    }
    paymentProducer = {
      addCancelPaymentJob: jest.fn().mockResolvedValue(undefined),
      removeCancelPaymentJob: jest.fn().mockResolvedValue(undefined),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrderService,
        {
          provide: OrderRepo,
          useValue: orderRepo,
        },
        {
          provide: PaymentProducer,
          useValue: paymentProducer,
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

  describe('OrderService.create', () => {
    const body: CreateOrderBodyType = [{ shopId: 2, receiver: validReceiver, cartItemIds: [11] }]

    it('returns paymentId and created orders and enqueues post-commit delayed cancel job when OrderRepo.create succeeds', async () => {
      const expected = { paymentId: 50, orders: [makeOrderWithItems()] }
      orderRepo.create.mockResolvedValue({ status: 'OK', data: expected })

      const result = await service.create({ userId: 7, body })

      expect(orderRepo.create).toHaveBeenCalledWith({ userId: 7, body })
      expect(paymentProducer.addCancelPaymentJob).toHaveBeenCalledTimes(1)
      expect(paymentProducer.addCancelPaymentJob).toHaveBeenCalledWith(50)
      expect(result).toEqual(expected)
    })

    it('still succeeds (Dual-Write Strategy C best-effort) when Redis fails during addCancelPaymentJob', async () => {
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
      const failingQueue = {
        add: jest.fn().mockRejectedValue(new Error('Redis down')),
      } as unknown as Queue<CancelPaymentJobPayload>
      const realProducer = new PaymentProducer(failingQueue)
      const serviceWithRealProducer = new OrderService(orderRepo as unknown as OrderRepo, realProducer)
      const expected = { paymentId: 50, orders: [makeOrderWithItems()] }
      orderRepo.create.mockResolvedValue({ status: 'OK', data: expected })

      try {
        await expect(serviceWithRealProducer.create({ userId: 7, body })).resolves.toEqual(expected)
        expect(errorSpy).toHaveBeenCalledTimes(1)
      } finally {
        errorSpy.mockRestore()
      }
    })

    it.each<[CreateOrderFailureStatus, HttpException]>([
      ['NOT_FOUND_CART_ITEM', NotFoundCartItemException],
      ['NOT_FOUND_SKU', NotFoundSKUException],
      ['NOT_FOUND_PRODUCT', NotFoundProductException],
      ['CANNOT_ORDER_OWN_PRODUCT', CannotOrderOwnProductException],
      ['SKU_NOT_BELONG_TO_SHOP', SKUNotBelongToShopException],
      ['SHOP_NOT_AVAILABLE', ShopNotAvailableException],
      ['OUT_OF_STOCK', OutOfStockSKUException],
    ])('maps failure status %s to the matching domain exception', async (status, expectedException) => {
      orderRepo.create.mockResolvedValue({ status })

      await expect(service.create({ userId: 7, body })).rejects.toBe(expectedException)
      expect(paymentProducer.addCancelPaymentJob).not.toHaveBeenCalled()
    })

    it('maps defensive Prisma P2003/P2025 errors and rethrows unexpected infrastructure errors', async () => {
      orderRepo.create.mockRejectedValueOnce(makePrismaKnownError('P2003'))
      await expect(service.create({ userId: 7, body })).rejects.toBe(NotFoundSKUException)

      orderRepo.create.mockRejectedValueOnce(makePrismaKnownError('P2025'))
      await expect(service.create({ userId: 7, body })).rejects.toBe(NotFoundCartItemException)

      const unexpected = new Error('DB connection lost')
      orderRepo.create.mockRejectedValueOnce(unexpected)
      await expect(service.create({ userId: 7, body })).rejects.toBe(unexpected)
    })
  })

  describe('OrderService.cancel', () => {
    it('returns paymentId and all cancelled orders when OrderRepo.cancelByBuyer succeeds', async () => {
      const expected = {
        paymentId: 50,
        orders: [
          makeOrderWithItems({ id: 101, status: OrderStatus.CANCELLED, updatedById: 7 }),
          makeOrderWithItems({ id: 102, shopId: 3, status: OrderStatus.CANCELLED, updatedById: 7 }),
        ],
      }
      orderRepo.cancelByBuyer.mockResolvedValue({ status: 'OK', data: expected })

      const result = await service.cancel({ orderId: 101, userId: 7 })

      expect(orderRepo.cancelByBuyer).toHaveBeenCalledWith({ orderId: 101, userId: 7 })
      expect(paymentProducer.removeCancelPaymentJob).toHaveBeenCalledTimes(1)
      expect(paymentProducer.removeCancelPaymentJob).toHaveBeenCalledWith(50)
      expect(result).toEqual(expected)
    })

    it('still succeeds (Dual-Write Strategy C best-effort) when Redis fails during removeCancelPaymentJob', async () => {
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined)
      const failingQueue = {
        remove: jest.fn().mockRejectedValue(new Error('Redis down')),
      } as unknown as Queue<CancelPaymentJobPayload>
      const realProducer = new PaymentProducer(failingQueue)
      const serviceWithRealProducer = new OrderService(orderRepo as unknown as OrderRepo, realProducer)
      const expected = {
        paymentId: 50,
        orders: [makeOrderWithItems({ id: 101, status: OrderStatus.CANCELLED, updatedById: 7 })],
      }
      orderRepo.cancelByBuyer.mockResolvedValue({ status: 'OK', data: expected })

      try {
        await expect(serviceWithRealProducer.cancel({ orderId: 101, userId: 7 })).resolves.toEqual(expected)
        expect(errorSpy).toHaveBeenCalledTimes(1)
      } finally {
        errorSpy.mockRestore()
      }
    })

    it('throws 404 OrderNotFoundException when OrderRepo.cancelByBuyer returns ORDER_NOT_FOUND', async () => {
      orderRepo.cancelByBuyer.mockResolvedValue({ status: 'ORDER_NOT_FOUND' })

      await expect(service.cancel({ orderId: 999, userId: 7 })).rejects.toBe(OrderNotFoundException)
      expect(paymentProducer.removeCancelPaymentJob).not.toHaveBeenCalled()
    })

    it('throws 400 CannotCancelOrderException when OrderRepo.cancelByBuyer returns CANNOT_CANCEL_ORDER', async () => {
      orderRepo.cancelByBuyer.mockResolvedValue({ status: 'CANNOT_CANCEL_ORDER' })

      await expect(service.cancel({ orderId: 101, userId: 7 })).rejects.toBe(CannotCancelOrderException)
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
      const prisma = prismaService as unknown as PrismaService
      repo = new OrderRepo(prisma, new SharedPaymentRepository(prisma))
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
      const prisma = prismaService as unknown as PrismaService
      repo = new OrderRepo(prisma, new SharedPaymentRepository(prisma))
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

  describe('OrderRepo.create', () => {
    let repo: OrderRepo
    let tx: {
      $executeRaw: jest.Mock
      cartItem: {
        findMany: jest.Mock
        deleteMany: jest.Mock
      }
      sKU: {
        updateMany: jest.Mock
      }
      payment: {
        create: jest.Mock
      }
      order: {
        create: jest.Mock
      }
    }
    let transactionMock: jest.Mock

    beforeEach(() => {
      tx = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        cartItem: {
          findMany: jest.fn(),
          deleteMany: jest.fn().mockResolvedValue({ count: 3 }),
        },
        sKU: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        payment: {
          create: jest.fn().mockResolvedValue({ id: 50, status: PaymentStatus.PENDING }),
        },
        order: {
          create: jest.fn(),
        },
      }
      transactionMock = jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx))
      const prisma = { $transaction: transactionMock } as unknown as PrismaService
      repo = new OrderRepo(prisma, new SharedPaymentRepository(prisma))
    })

    it('locks cart namespace 1001, decrements SKUs in skuId ASC order, freezes 4-field translations, dedupes _OrderToProduct, and deletes selected cart items', async () => {
      const body: CreateOrderBodyType = [
        { shopId: 2, receiver: validReceiver, cartItemIds: [11, 12] },
        { shopId: 3, receiver: validReceiver, cartItemIds: [13] },
      ]
      const itemA1 = makeCheckoutCartItem({ id: 11, skuId: 200, quantity: 2, productId: 50, shopId: 2, price: 250_000 })
      const itemA2 = makeCheckoutCartItem({ id: 12, skuId: 100, quantity: 1, productId: 50, shopId: 2, price: 260_000 })
      const itemB1 = makeCheckoutCartItem({ id: 13, skuId: 150, quantity: 3, productId: 60, shopId: 3, price: 99_000 })
      tx.cartItem.findMany.mockResolvedValue([itemA1, itemA2, itemB1])

      const order1 = makeOrderWithItems({ id: 101, shopId: 2, paymentId: 50 })
      const order2 = makeOrderWithItems({ id: 102, shopId: 3, paymentId: 50 })
      tx.order.create.mockResolvedValueOnce(order1).mockResolvedValueOnce(order2)

      const result = await repo.create({ userId: 7, body })

      expect(tx.$executeRaw).toHaveBeenCalledTimes(1)
      const [lockSql, lockNs, lockUserId] = tx.$executeRaw.mock.calls[0] as [TemplateStringsArray, number, number]
      expect(lockSql.join('')).toContain('pg_advisory_xact_lock')
      expect(lockNs).toBe(CART_MUTATION_LOCK_NAMESPACE)
      expect(lockUserId).toBe(7)

      expect(tx.sKU.updateMany).toHaveBeenCalledTimes(3)
      const decrementedSkuIds = tx.sKU.updateMany.mock.calls.map(
        (call: [{ where: { id: number } }]) => call[0].where.id,
      )
      expect(decrementedSkuIds).toEqual([100, 150, 200])
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(1, {
        where: { id: 100, deletedAt: null, stock: { gte: 1 } },
        data: { stock: { decrement: 1 } },
      })
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id: 150, deletedAt: null, stock: { gte: 3 } },
        data: { stock: { decrement: 3 } },
      })
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(3, {
        where: { id: 200, deletedAt: null, stock: { gte: 2 } },
        data: { stock: { decrement: 2 } },
      })

      expect(tx.payment.create).toHaveBeenCalledWith({
        data: { status: PaymentStatus.PENDING },
      })

      expect(tx.order.create).toHaveBeenCalledTimes(2)
      expect(tx.order.create).toHaveBeenNthCalledWith(1, {
        data: {
          userId: 7,
          shopId: 2,
          paymentId: 50,
          status: OrderStatus.PENDING_PAYMENT,
          receiver: validReceiver,
          createdById: 7,
          items: {
            create: [
              {
                productName: 'Product 50',
                skuPrice: 250_000,
                image: 'https://cdn.example.com/sku-200.png',
                skuValue: 'SKU-200',
                skuId: 200,
                quantity: 2,
                productId: 50,
                productTranslations: itemA1.sku.product.productTranslations,
              },
              {
                productName: 'Product 50',
                skuPrice: 260_000,
                image: 'https://cdn.example.com/sku-100.png',
                skuValue: 'SKU-100',
                skuId: 100,
                quantity: 1,
                productId: 50,
                productTranslations: itemA2.sku.product.productTranslations,
              },
            ],
          },
          products: {
            connect: [{ id: 50 }],
          },
        },
        include: {
          items: { orderBy: { id: 'asc' } },
        },
      })

      expect(tx.cartItem.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: [11, 12, 13] }, userId: 7 },
      })

      expect(result).toEqual({
        status: 'OK',
        data: {
          paymentId: 50,
          orders: [order1, order2],
        },
      })
    })

    it('returns NOT_FOUND_CART_ITEM when any cartItemId is missing or belongs to another buyer', async () => {
      tx.cartItem.findMany.mockResolvedValue([])

      const result = await repo.create({
        userId: 7,
        body: [{ shopId: 2, receiver: validReceiver, cartItemIds: [11] }],
      })

      expect(result).toEqual({ status: 'NOT_FOUND_CART_ITEM' })
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
      expect(tx.payment.create).not.toHaveBeenCalled()
    })

    it('returns NOT_FOUND_SKU when SKU is soft-deleted', async () => {
      tx.cartItem.findMany.mockResolvedValue([
        makeCheckoutCartItem({ id: 11, skuId: 100, quantity: 1, productId: 50, shopId: 2, skuDeletedAt: fixedDate }),
      ])

      const result = await repo.create({
        userId: 7,
        body: [{ shopId: 2, receiver: validReceiver, cartItemIds: [11] }],
      })

      expect(result).toEqual({ status: 'NOT_FOUND_SKU' })
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('returns NOT_FOUND_PRODUCT for soft-deleted, draft (publishedAt=null), or future-scheduled products', async () => {
      const variants = [
        { productDeletedAt: fixedDate, publishedAt: pastDate },
        { productDeletedAt: null, publishedAt: null },
        { productDeletedAt: null, publishedAt: futureDate },
      ]

      for (const variant of variants) {
        tx.cartItem.findMany.mockResolvedValueOnce([
          makeCheckoutCartItem({ id: 11, skuId: 100, quantity: 1, productId: 50, shopId: 2, ...variant }),
        ])
        const result = await repo.create({
          userId: 7,
          body: [{ shopId: 2, receiver: validReceiver, cartItemIds: [11] }],
        })
        expect(result).toEqual({ status: 'NOT_FOUND_PRODUCT' })
      }
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('returns CANNOT_ORDER_OWN_PRODUCT when buyer targets own shop or own product', async () => {
      tx.cartItem.findMany.mockResolvedValueOnce([
        makeCheckoutCartItem({ id: 11, skuId: 100, quantity: 1, productId: 50, shopId: 7 }),
      ])
      const ownShop = await repo.create({
        userId: 7,
        body: [{ shopId: 7, receiver: validReceiver, cartItemIds: [11] }],
      })
      expect(ownShop).toEqual({ status: 'CANNOT_ORDER_OWN_PRODUCT' })

      tx.cartItem.findMany.mockResolvedValueOnce([
        makeCheckoutCartItem({ id: 11, skuId: 100, quantity: 1, productId: 50, shopId: 7 }),
      ])
      const ownProduct = await repo.create({
        userId: 7,
        body: [{ shopId: 2, receiver: validReceiver, cartItemIds: [11] }],
      })
      expect(ownProduct).toEqual({ status: 'CANNOT_ORDER_OWN_PRODUCT' })
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('checks SKU_NOT_BELONG_TO_SHOP BEFORE SHOP_NOT_AVAILABLE to prevent Shop Status Oracle', async () => {
      tx.cartItem.findMany.mockResolvedValue([
        makeCheckoutCartItem({
          id: 11,
          skuId: 100,
          quantity: 1,
          productId: 50,
          shopId: 99,
          shopStatus: UserStatus.BLOCKED,
        }),
      ])

      const result = await repo.create({
        userId: 7,
        body: [{ shopId: 2, receiver: validReceiver, cartItemIds: [11] }],
      })

      expect(result).toEqual({ status: 'SKU_NOT_BELONG_TO_SHOP' })
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('returns SHOP_NOT_AVAILABLE when shop account is BLOCKED, INACTIVE, or soft-deleted', async () => {
      const variants = [
        { shopStatus: UserStatus.BLOCKED, shopDeletedAt: null },
        { shopStatus: UserStatus.INACTIVE, shopDeletedAt: null },
        { shopStatus: UserStatus.ACTIVE, shopDeletedAt: fixedDate },
      ]

      for (const variant of variants) {
        tx.cartItem.findMany.mockResolvedValueOnce([
          makeCheckoutCartItem({ id: 11, skuId: 100, quantity: 1, productId: 50, shopId: 2, ...variant }),
        ])
        const result = await repo.create({
          userId: 7,
          body: [{ shopId: 2, receiver: validReceiver, cartItemIds: [11] }],
        })
        expect(result).toEqual({ status: 'SHOP_NOT_AVAILABLE' })
      }
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('throws inside $transaction callback to force PostgreSQL ROLLBACK when a subsequent SKU fails atomic stock decrement', async () => {
      let callbackRejected = false
      transactionMock.mockImplementationOnce(async (cb: (client: typeof tx) => Promise<unknown>) => {
        try {
          return await cb(tx)
        } catch (error) {
          callbackRejected = true
          throw error
        }
      })

      tx.cartItem.findMany.mockResolvedValue([
        makeCheckoutCartItem({ id: 11, skuId: 100, quantity: 1, productId: 50, shopId: 2 }),
        makeCheckoutCartItem({ id: 12, skuId: 200, quantity: 5, productId: 50, shopId: 2 }),
      ])
      tx.sKU.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 })

      const result = await repo.create({
        userId: 7,
        body: [{ shopId: 2, receiver: validReceiver, cartItemIds: [11, 12] }],
      })

      expect(callbackRejected).toBe(true)
      expect(result).toEqual({ status: 'OUT_OF_STOCK' })
      expect(tx.payment.create).not.toHaveBeenCalled()
      expect(tx.order.create).not.toHaveBeenCalled()
      expect(tx.cartItem.deleteMany).not.toHaveBeenCalled()
    })
  })

  describe('OrderRepo.cancelByBuyer', () => {
    let repo: OrderRepo
    let tx: {
      $queryRaw: jest.Mock
      order: {
        findFirst: jest.Mock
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
    let transactionMock: jest.Mock

    beforeEach(() => {
      tx = {
        $queryRaw: jest.fn(),
        order: {
          findFirst: jest.fn(),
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
      transactionMock = jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx))
      const prisma = { $transaction: transactionMock } as unknown as PrismaService
      repo = new OrderRepo(prisma, new SharedPaymentRepository(prisma))
    })

    it('enforces early ownership check, one-way Payment -> Orders(id ASC) lock, Option B full-session cancel, conditional Payment=FAILED, and aggregated skuId ASC stock restore skipping null skuId', async () => {
      tx.order.findFirst.mockResolvedValue({ id: 101, paymentId: 50 })
      tx.$queryRaw.mockResolvedValueOnce([{ id: 50, status: PaymentStatus.PENDING }]).mockResolvedValueOnce([
        { id: 101, userId: 7, shopId: 2, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 },
        { id: 102, userId: 7, shopId: 3, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 },
      ])
      tx.productSKUSnapshot.findMany.mockResolvedValue([
        { skuId: 200, quantity: 2 },
        { skuId: null, quantity: 5 },
        { skuId: 100, quantity: 1 },
        { skuId: 200, quantity: 3 },
      ])
      const cancelled1 = makeOrderWithItems({ id: 101, shopId: 2, status: OrderStatus.CANCELLED, updatedById: 7 })
      const cancelled2 = makeOrderWithItems({ id: 102, shopId: 3, status: OrderStatus.CANCELLED, updatedById: 7 })
      tx.order.findMany.mockResolvedValue([cancelled1, cancelled2])

      const result = await repo.cancelByBuyer({ orderId: 101, userId: 7 })

      expect(tx.order.findFirst).toHaveBeenCalledWith({
        where: { id: 101, userId: 7, deletedAt: null },
        select: { id: true, paymentId: true },
      })

      expect(tx.$queryRaw).toHaveBeenCalledTimes(2)
      const [paymentLockSql, paymentLockId] = tx.$queryRaw.mock.calls[0] as [TemplateStringsArray, number]
      expect(paymentLockSql.join('')).toContain('"Payment"')
      expect(paymentLockSql.join('')).toContain('FOR UPDATE')
      expect(paymentLockId).toBe(50)

      const [ordersLockSql, ordersLockPaymentId] = tx.$queryRaw.mock.calls[1] as [TemplateStringsArray, number]
      expect(ordersLockSql.join('')).toContain('"Order"')
      expect(ordersLockSql.join('')).toContain('ORDER BY id ASC FOR UPDATE')
      expect(ordersLockPaymentId).toBe(50)

      expect(tx.order.updateMany).toHaveBeenCalledWith({
        where: { id: { in: [101, 102] } },
        data: { status: OrderStatus.CANCELLED, updatedById: 7 },
      })
      expect(tx.payment.updateMany).toHaveBeenCalledWith({
        where: { id: 50, status: PaymentStatus.PENDING },
        data: { status: PaymentStatus.FAILED },
      })
      expect(tx.productSKUSnapshot.findMany).toHaveBeenCalledWith({
        where: { orderId: { in: [101, 102] } },
        select: { skuId: true, quantity: true },
      })

      expect(tx.sKU.updateMany).toHaveBeenCalledTimes(2)
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(1, {
        where: { id: 100, deletedAt: null },
        data: { stock: { increment: 1 } },
      })
      expect(tx.sKU.updateMany).toHaveBeenNthCalledWith(2, {
        where: { id: 200, deletedAt: null },
        data: { stock: { increment: 5 } },
      })

      expect(tx.order.findMany).toHaveBeenCalledWith({
        where: { id: { in: [101, 102] } },
        include: { items: { orderBy: { id: 'asc' } } },
        orderBy: { id: 'asc' },
      })
      expect(result).toEqual({
        status: 'OK',
        data: {
          paymentId: 50,
          orders: [cancelled1, cancelled2],
        },
      })
    })

    it('returns ORDER_NOT_FOUND without acquiring Payment FOR UPDATE when early ownership lookup misses', async () => {
      tx.order.findFirst.mockResolvedValue(null)

      const result = await repo.cancelByBuyer({ orderId: 999, userId: 7 })

      expect(result).toEqual({ status: 'ORDER_NOT_FOUND' })
      expect(tx.$queryRaw).not.toHaveBeenCalled()
      expect(tx.order.updateMany).not.toHaveBeenCalled()
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('returns ORDER_NOT_FOUND on post-lock TOCTOU ownership mismatch without mutating state', async () => {
      tx.order.findFirst.mockResolvedValue({ id: 101, paymentId: 50 })
      tx.$queryRaw
        .mockResolvedValueOnce([{ id: 50, status: PaymentStatus.PENDING }])
        .mockResolvedValueOnce([{ id: 101, userId: 99, shopId: 2, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 }])

      const result = await repo.cancelByBuyer({ orderId: 101, userId: 7 })

      expect(result).toEqual({ status: 'ORDER_NOT_FOUND' })
      expect(tx.order.updateMany).not.toHaveBeenCalled()
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('returns CANNOT_CANCEL_ORDER without restoring stock when order is already CANCELLED or PENDING_PICKUP (double-cancel / paid guard)', async () => {
      for (const status of [OrderStatus.CANCELLED, OrderStatus.PENDING_PICKUP]) {
        tx.order.findFirst.mockResolvedValueOnce({ id: 101, paymentId: 50 })
        tx.$queryRaw
          .mockResolvedValueOnce([{ id: 50, status: PaymentStatus.PENDING }])
          .mockResolvedValueOnce([{ id: 101, userId: 7, shopId: 2, status, paymentId: 50 }])

        const result = await repo.cancelByBuyer({ orderId: 101, userId: 7 })

        expect(result).toEqual({ status: 'CANNOT_CANCEL_ORDER' })
      }
      expect(tx.order.updateMany).not.toHaveBeenCalled()
      expect(tx.payment.updateMany).not.toHaveBeenCalled()
      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('cancels and restores snapshots only for orders still in PENDING_PAYMENT within the locked payment session', async () => {
      tx.order.findFirst.mockResolvedValue({ id: 101, paymentId: 50 })
      tx.$queryRaw.mockResolvedValueOnce([{ id: 50, status: PaymentStatus.PENDING }]).mockResolvedValueOnce([
        { id: 101, userId: 7, shopId: 2, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 },
        { id: 102, userId: 7, shopId: 3, status: OrderStatus.CANCELLED, paymentId: 50 },
      ])
      tx.productSKUSnapshot.findMany.mockResolvedValue([{ skuId: 100, quantity: 2 }])
      const cancelled1 = makeOrderWithItems({ id: 101, status: OrderStatus.CANCELLED, updatedById: 7 })
      tx.order.findMany.mockResolvedValue([cancelled1])

      const result = await repo.cancelByBuyer({ orderId: 101, userId: 7 })

      expect(tx.order.updateMany).toHaveBeenCalledWith({
        where: { id: { in: [101] } },
        data: { status: OrderStatus.CANCELLED, updatedById: 7 },
      })
      expect(tx.productSKUSnapshot.findMany).toHaveBeenCalledWith({
        where: { orderId: { in: [101] } },
        select: { skuId: true, quantity: true },
      })
      expect(result).toEqual({
        status: 'OK',
        data: { paymentId: 50, orders: [cancelled1] },
      })
    })

    it('completes session cancel cleanly without calling sKU.updateMany when all snapshots have null skuId', async () => {
      tx.order.findFirst.mockResolvedValue({ id: 101, paymentId: 50 })
      tx.$queryRaw
        .mockResolvedValueOnce([{ id: 50, status: PaymentStatus.PENDING }])
        .mockResolvedValueOnce([{ id: 101, userId: 7, shopId: 2, status: OrderStatus.PENDING_PAYMENT, paymentId: 50 }])
      tx.productSKUSnapshot.findMany.mockResolvedValue([{ skuId: null, quantity: 4 }])
      const cancelled1 = makeOrderWithItems({ id: 101, status: OrderStatus.CANCELLED, updatedById: 7 })
      tx.order.findMany.mockResolvedValue([cancelled1])

      const result = await repo.cancelByBuyer({ orderId: 101, userId: 7 })

      expect(tx.sKU.updateMany).not.toHaveBeenCalled()
      expect(result).toEqual({
        status: 'OK',
        data: { paymentId: 50, orders: [cancelled1] },
      })
    })
  })
})
