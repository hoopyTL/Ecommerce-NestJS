import { BadRequestException, NotFoundException } from '@nestjs/common'
import { OrderStatus } from 'src/shared/constants/order.constant'
import { PaymentStatus } from 'src/shared/constants/payment.constant'
import {
  CannotCancelOrderException,
  CannotOrderOwnProductException,
  InvalidOrderStatusTransitionException,
  NotFoundCartItemException,
  NotFoundProductException,
  NotFoundSKUException,
  OrderNotFoundException,
  OutOfStockSKUException,
  ShopNotAvailableException,
  SKUNotBelongToShopException,
} from './order.error'
import {
  CancelOrderResSchema,
  CreateOrderBodySchema,
  CreateOrderResSchema,
  GetManageOrderListQuerySchema,
  GetOrderDetailResSchema,
  GetOrderListQuerySchema,
  GetOrderListResSchema,
  GetOrderParamsSchema,
  MAX_CHECKOUT_CART_ITEMS,
  MAX_CHECKOUT_SHOPS,
  MAX_INT4,
  MAX_ORDER_PAGE,
  OrderWithItemsSchema,
  UpdateOrderStatusBodySchema,
  UpdateOrderStatusResSchema,
} from './order.model'

const validReceiver = {
  name: 'Nguyen Van A',
  phone: '0901234567',
  address: '123 Nguyen Trai, District 1, HCMC',
}

describe('Order constants, errors, and Zod schemas', () => {
  describe('Shared OrderStatus and PaymentStatus constants', () => {
    it('defines all 6 OrderStatus values matching Prisma enum', () => {
      expect(OrderStatus).toEqual({
        PENDING_PAYMENT: 'PENDING_PAYMENT',
        PENDING_PICKUP: 'PENDING_PICKUP',
        PENDING_DELIVERY: 'PENDING_DELIVERY',
        DELIVERED: 'DELIVERED',
        RETURNED: 'RETURNED',
        CANCELLED: 'CANCELLED',
      })
    })

    it('defines all 3 PaymentStatus values matching Prisma enum', () => {
      expect(PaymentStatus).toEqual({
        PENDING: 'PENDING',
        SUCCESS: 'SUCCESS',
        FAILED: 'FAILED',
      })
    })
  })

  describe('order.error.ts', () => {
    it('defines 404 NotFound exceptions with standard Error.<Key> messages', () => {
      const cases: Array<[NotFoundException, string]> = [
        [OrderNotFoundException, 'Error.OrderNotFound'],
        [NotFoundCartItemException, 'Error.NotFoundCartItem'],
        [NotFoundSKUException, 'Error.NotFoundSKU'],
        [NotFoundProductException, 'Error.NotFoundProduct'],
      ]

      for (const [exception, expectedMessage] of cases) {
        expect(exception).toBeInstanceOf(NotFoundException)
        expect(exception.getStatus()).toBe(404)
        expect(exception.message).toBe(expectedMessage)
      }
    })

    it('defines 400 BadRequest domain exceptions with standard Error.<Key> messages', () => {
      const cases: Array<[BadRequestException, string]> = [
        [CannotOrderOwnProductException, 'Error.CannotOrderOwnProduct'],
        [ShopNotAvailableException, 'Error.ShopNotAvailable'],
        [SKUNotBelongToShopException, 'Error.SKUNotBelongToShop'],
        [OutOfStockSKUException, 'Error.OutOfStockSKU'],
        [CannotCancelOrderException, 'Error.CannotCancelOrder'],
        [InvalidOrderStatusTransitionException, 'Error.InvalidOrderStatusTransition'],
      ]

      for (const [exception, expectedMessage] of cases) {
        expect(exception).toBeInstanceOf(BadRequestException)
        expect(exception.getStatus()).toBe(400)
        expect(exception.message).toBe(expectedMessage)
      }
    })
  })

  describe('INT4, OFFSET, and checkout bounds', () => {
    it('exports safe numeric bounds preventing INT4/OFFSET overflow and oversized checkout payloads', () => {
      expect(MAX_INT4).toBe(2_147_483_647)
      expect(MAX_ORDER_PAGE).toBe(21_474_836)
      expect((MAX_ORDER_PAGE - 1) * 100).toBeLessThanOrEqual(MAX_INT4)
      expect(MAX_CHECKOUT_SHOPS).toBe(20)
      expect(MAX_CHECKOUT_CART_ITEMS).toBe(100)
    })
  })

  describe('GetOrderListQuerySchema', () => {
    it('applies defaults, accepts optional status, and allows extra ?lang= without .strict()', () => {
      expect(GetOrderListQuerySchema.parse({})).toEqual({ page: 1, limit: 10 })
      expect(
        GetOrderListQuerySchema.parse({
          page: '2',
          limit: '25',
          status: 'PENDING_PAYMENT',
          lang: 'vi',
        }),
      ).toEqual({
        page: 2,
        limit: 25,
        status: 'PENDING_PAYMENT',
      })
      expect(GetOrderListQuerySchema.parse({ page: String(MAX_ORDER_PAGE), limit: '100' })).toEqual({
        page: MAX_ORDER_PAGE,
        limit: 100,
      })
    })

    it('rejects invalid page, overflow page (> MAX_ORDER_PAGE), limit > 100, and unknown status', () => {
      expect(GetOrderListQuerySchema.safeParse({ page: '0' }).success).toBe(false)
      expect(GetOrderListQuerySchema.safeParse({ page: '-1' }).success).toBe(false)
      expect(GetOrderListQuerySchema.safeParse({ page: '1.5' }).success).toBe(false)
      expect(GetOrderListQuerySchema.safeParse({ page: String(MAX_ORDER_PAGE + 1) }).success).toBe(false)
      expect(GetOrderListQuerySchema.safeParse({ page: '999999999999' }).success).toBe(false)
      expect(GetOrderListQuerySchema.safeParse({ limit: '0' }).success).toBe(false)
      expect(GetOrderListQuerySchema.safeParse({ limit: '101' }).success).toBe(false)
      expect(GetOrderListQuerySchema.safeParse({ status: 'UNKNOWN' }).success).toBe(false)
    })
  })

  describe('GetManageOrderListQuerySchema', () => {
    it('accepts optional positive INT4 shopId/userId/status and allows extra ?lang=', () => {
      expect(GetManageOrderListQuerySchema.parse({})).toEqual({ page: 1, limit: 10 })
      expect(
        GetManageOrderListQuerySchema.parse({
          page: '1',
          limit: '20',
          status: 'PENDING_PICKUP',
          shopId: String(MAX_INT4),
          userId: '42',
          lang: 'en',
        }),
      ).toEqual({
        page: 1,
        limit: 20,
        status: 'PENDING_PICKUP',
        shopId: MAX_INT4,
        userId: 42,
      })
    })

    it('rejects non-positive or overflow shopId and userId', () => {
      expect(GetManageOrderListQuerySchema.safeParse({ shopId: '0' }).success).toBe(false)
      expect(GetManageOrderListQuerySchema.safeParse({ shopId: '-5' }).success).toBe(false)
      expect(GetManageOrderListQuerySchema.safeParse({ shopId: String(MAX_INT4 + 1) }).success).toBe(false)
      expect(GetManageOrderListQuerySchema.safeParse({ userId: '0' }).success).toBe(false)
      expect(GetManageOrderListQuerySchema.safeParse({ userId: String(MAX_INT4 + 1) }).success).toBe(false)
    })
  })

  describe('GetOrderParamsSchema', () => {
    it('coerces positive INT4 orderId and rejects invalid or extra params', () => {
      expect(GetOrderParamsSchema.parse({ orderId: '7' })).toEqual({ orderId: 7 })
      expect(GetOrderParamsSchema.parse({ orderId: String(MAX_INT4) })).toEqual({ orderId: MAX_INT4 })

      expect(GetOrderParamsSchema.safeParse({ orderId: '0' }).success).toBe(false)
      expect(GetOrderParamsSchema.safeParse({ orderId: '-1' }).success).toBe(false)
      expect(GetOrderParamsSchema.safeParse({ orderId: 'abc' }).success).toBe(false)
      expect(GetOrderParamsSchema.safeParse({ orderId: String(MAX_INT4 + 1) }).success).toBe(false)
      expect(GetOrderParamsSchema.safeParse({ orderId: '7', extra: 'x' }).success).toBe(false)
    })
  })

  describe('CreateOrderBodySchema', () => {
    it('accepts valid multi-shop checkout payload and trims receiver strings', () => {
      const parsed = CreateOrderBodySchema.parse([
        {
          shopId: 2,
          receiver: {
            name: '  Nguyen Van A  ',
            phone: ' 0901234567 ',
            address: ' 123 Nguyen Trai ',
          },
          cartItemIds: [10, 11],
        },
        {
          shopId: 3,
          receiver: validReceiver,
          cartItemIds: [12],
        },
      ])

      expect(parsed).toEqual([
        {
          shopId: 2,
          receiver: {
            name: 'Nguyen Van A',
            phone: '0901234567',
            address: '123 Nguyen Trai',
          },
          cartItemIds: [10, 11],
        },
        {
          shopId: 3,
          receiver: validReceiver,
          cartItemIds: [12],
        },
      ])
    })

    it('rejects empty body, > MAX_CHECKOUT_SHOPS, empty cartItemIds, invalid receiver, and extra fields', () => {
      expect(CreateOrderBodySchema.safeParse([]).success).toBe(false)

      const tooManyShops = Array.from({ length: MAX_CHECKOUT_SHOPS + 1 }, (_, i) => ({
        shopId: i + 1,
        receiver: validReceiver,
        cartItemIds: [i + 1],
      }))
      expect(CreateOrderBodySchema.safeParse(tooManyShops).success).toBe(false)

      expect(CreateOrderBodySchema.safeParse([{ shopId: 2, receiver: validReceiver, cartItemIds: [] }]).success).toBe(
        false,
      )
      expect(
        CreateOrderBodySchema.safeParse([
          { shopId: 2, receiver: { ...validReceiver, phone: '12345' }, cartItemIds: [1] },
        ]).success,
      ).toBe(false)
      expect(
        CreateOrderBodySchema.safeParse([{ shopId: 2, receiver: { ...validReceiver, name: '   ' }, cartItemIds: [1] }])
          .success,
      ).toBe(false)
      expect(
        CreateOrderBodySchema.safeParse([{ shopId: 2, receiver: { ...validReceiver, extra: true }, cartItemIds: [1] }])
          .success,
      ).toBe(false)
      expect(
        CreateOrderBodySchema.safeParse([{ shopId: 2, receiver: validReceiver, cartItemIds: [1], extra: 1 }]).success,
      ).toBe(false)
      expect(
        CreateOrderBodySchema.safeParse([{ shopId: MAX_INT4 + 1, receiver: validReceiver, cartItemIds: [1] }]).success,
      ).toBe(false)
      expect(
        CreateOrderBodySchema.safeParse([{ shopId: 2, receiver: validReceiver, cartItemIds: [MAX_INT4 + 1] }]).success,
      ).toBe(false)
    })

    it('rejects duplicate shopId across groups with Error.DuplicateShopInOrder', () => {
      const result = CreateOrderBodySchema.safeParse([
        { shopId: 2, receiver: validReceiver, cartItemIds: [1] },
        { shopId: 2, receiver: validReceiver, cartItemIds: [2] },
      ])

      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.issues.some((issue) => issue.message === 'Error.DuplicateShopInOrder')).toBe(true)
      }
    })

    it('rejects duplicate cartItemIds within the same group or across groups with Error.DuplicateCartItemIdInOrder', () => {
      const sameGroup = CreateOrderBodySchema.safeParse([{ shopId: 2, receiver: validReceiver, cartItemIds: [10, 10] }])
      expect(sameGroup.success).toBe(false)
      if (!sameGroup.success) {
        expect(sameGroup.error.issues.some((issue) => issue.message === 'Error.DuplicateCartItemIdInOrder')).toBe(true)
      }

      const crossGroup = CreateOrderBodySchema.safeParse([
        { shopId: 2, receiver: validReceiver, cartItemIds: [10] },
        { shopId: 3, receiver: validReceiver, cartItemIds: [10] },
      ])
      expect(crossGroup.success).toBe(false)
      if (!crossGroup.success) {
        expect(crossGroup.error.issues.some((issue) => issue.message === 'Error.DuplicateCartItemIdInOrder')).toBe(true)
      }
    })

    it('rejects total cartItemIds across all shops exceeding MAX_CHECKOUT_CART_ITEMS with Error.TooManyCartItemsInOrder', () => {
      const result = CreateOrderBodySchema.safeParse([
        {
          shopId: 2,
          receiver: validReceiver,
          cartItemIds: Array.from({ length: 60 }, (_, i) => i + 1),
        },
        {
          shopId: 3,
          receiver: validReceiver,
          cartItemIds: Array.from({ length: 41 }, (_, i) => i + 61),
        },
      ])

      expect(result.success).toBe(false)
      if (!result.success) {
        expect(result.error.issues.some((issue) => issue.message === 'Error.TooManyCartItemsInOrder')).toBe(true)
      }
    })
  })

  describe('UpdateOrderStatusBodySchema', () => {
    it('accepts valid OrderStatus values and rejects unknown status or extra fields', () => {
      expect(UpdateOrderStatusBodySchema.parse({ status: 'PENDING_DELIVERY' })).toEqual({
        status: 'PENDING_DELIVERY',
      })
      expect(UpdateOrderStatusBodySchema.parse({ status: 'CANCELLED' })).toEqual({
        status: 'CANCELLED',
      })
      expect(UpdateOrderStatusBodySchema.safeParse({ status: 'INVALID' }).success).toBe(false)
      expect(UpdateOrderStatusBodySchema.safeParse({ status: 'DELIVERED', extra: true }).success).toBe(false)
    })
  })

  describe('Order output schemas with nullable FK fields', () => {
    it('serializes OrderWithItems, Detail, List, Create/Cancel, and UpdateStatus cleanly when all nullable columns are null', () => {
      const now = new Date('2026-12-10T00:00:00.000Z')
      const nullableOrderWithItems = {
        id: 100,
        userId: 1,
        status: 'DELIVERED',
        receiver: validReceiver,
        shopId: null,
        paymentId: 50,
        createdById: null,
        updatedById: null,
        deletedById: null,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
        items: [
          {
            id: 200,
            productName: 'T-Shirt',
            skuPrice: 250000,
            image: 'https://cdn.example.com/tshirt.png',
            skuValue: 'Red-M',
            skuId: null,
            orderId: null,
            quantity: 2,
            productId: null,
            productTranslations: [
              {
                id: 7,
                name: 'Ao thun',
                description: 'Mo ta',
                languageId: 'vi',
              },
            ],
            createdAt: now,
          },
        ],
      }

      expect(OrderWithItemsSchema.parse({ ...nullableOrderWithItems, leakedField: 'secret' })).toEqual(
        nullableOrderWithItems,
      )
      expect(UpdateOrderStatusResSchema.parse(nullableOrderWithItems)).toEqual(nullableOrderWithItems)
      expect(
        GetOrderDetailResSchema.parse({
          ...nullableOrderWithItems,
          payment: { id: 50, status: 'SUCCESS', createdAt: now },
        }),
      ).toEqual({
        ...nullableOrderWithItems,
        payment: { id: 50, status: 'SUCCESS', createdAt: now },
      })
      expect(
        GetOrderListResSchema.parse({
          data: [nullableOrderWithItems],
          totalItems: 1,
          page: 1,
          limit: 10,
          totalPages: 1,
        }),
      ).toEqual({
        data: [nullableOrderWithItems],
        totalItems: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      })
      expect(CreateOrderResSchema.parse({ paymentId: 50, orders: [nullableOrderWithItems] })).toEqual({
        paymentId: 50,
        orders: [nullableOrderWithItems],
      })
      expect(CancelOrderResSchema.parse({ paymentId: 50, orders: [nullableOrderWithItems] })).toEqual({
        paymentId: 50,
        orders: [nullableOrderWithItems],
      })

      expect(GetOrderDetailResSchema.safeParse(nullableOrderWithItems).success).toBe(false)
      expect(OrderWithItemsSchema.safeParse({ ...nullableOrderWithItems, status: 'INVALID' }).success).toBe(false)
    })
  })
})
