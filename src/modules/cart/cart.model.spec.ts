import { BadRequestException, NotFoundException } from '@nestjs/common'
import {
  CannotAddOwnProductToCartException,
  DifferentProductSKUException,
  InvalidQuantityException,
  NotFoundCartItemException,
  NotFoundProductException,
  NotFoundSKUException,
  OutOfStockSKUException,
} from './cart.error'
import {
  AddToCartBodySchema,
  DeleteCartBodySchema,
  DeleteCartResSchema,
  GetCartItemParamsSchema,
  GetCartQuerySchema,
  GetCartResSchema,
  MAX_CART_PAGE,
  MAX_INT4,
  UpdateCartItemBodySchema,
} from './cart.model'

describe('Cart errors and Zod schemas', () => {
  describe('cart.error.ts', () => {
    it('defines 404 NotFound exceptions with standard Error.<Key> messages', () => {
      expect(NotFoundSKUException).toBeInstanceOf(NotFoundException)
      expect(NotFoundSKUException.getStatus()).toBe(404)
      expect(NotFoundSKUException.message).toBe('Error.NotFoundSKU')

      expect(NotFoundProductException).toBeInstanceOf(NotFoundException)
      expect(NotFoundProductException.getStatus()).toBe(404)
      expect(NotFoundProductException.message).toBe('Error.NotFoundProduct')

      expect(NotFoundCartItemException).toBeInstanceOf(NotFoundException)
      expect(NotFoundCartItemException.getStatus()).toBe(404)
      expect(NotFoundCartItemException.message).toBe('Error.NotFoundCartItem')
    })

    it('defines 400 BadRequest domain exceptions with standard Error.<Key> messages', () => {
      expect(DifferentProductSKUException).toBeInstanceOf(BadRequestException)
      expect(DifferentProductSKUException.getStatus()).toBe(400)
      expect(DifferentProductSKUException.message).toBe('Error.DifferentProductSKU')

      expect(OutOfStockSKUException).toBeInstanceOf(BadRequestException)
      expect(OutOfStockSKUException.getStatus()).toBe(400)
      expect(OutOfStockSKUException.message).toBe('Error.OutOfStockSKU')

      expect(InvalidQuantityException).toBeInstanceOf(BadRequestException)
      expect(InvalidQuantityException.getStatus()).toBe(400)
      expect(InvalidQuantityException.message).toBe('Error.InvalidQuantity')

      expect(CannotAddOwnProductToCartException).toBeInstanceOf(BadRequestException)
      expect(CannotAddOwnProductToCartException.getStatus()).toBe(400)
      expect(CannotAddOwnProductToCartException.message).toBe('Error.CannotAddOwnProductToCart')
    })
  })

  describe('INT4 and OFFSET bounds', () => {
    it('exports MAX_INT4 and MAX_CART_PAGE preventing PostgreSQL INT4/OFFSET overflow', () => {
      expect(MAX_INT4).toBe(2_147_483_647)
      expect(MAX_CART_PAGE).toBe(21_474_836)
      expect((MAX_CART_PAGE - 1) * 100).toBeLessThanOrEqual(MAX_INT4)
    })
  })

  describe('GetCartQuerySchema', () => {
    it('applies defaults, coerces numeric query strings, and allows extra ?lang= without .strict()', () => {
      expect(GetCartQuerySchema.parse({})).toEqual({ page: 1, limit: 10 })
      expect(GetCartQuerySchema.parse({ page: '2', limit: '20', lang: 'vi' })).toEqual({ page: 2, limit: 20 })
      expect(GetCartQuerySchema.parse({ page: String(MAX_CART_PAGE), limit: '100' })).toEqual({
        page: MAX_CART_PAGE,
        limit: 100,
      })
    })

    it('rejects invalid page, overflow page (> MAX_CART_PAGE), and out-of-range limit', () => {
      expect(GetCartQuerySchema.safeParse({ page: '0' }).success).toBe(false)
      expect(GetCartQuerySchema.safeParse({ page: '-1' }).success).toBe(false)
      expect(GetCartQuerySchema.safeParse({ page: '1.5' }).success).toBe(false)
      expect(GetCartQuerySchema.safeParse({ page: '' }).success).toBe(false)
      expect(GetCartQuerySchema.safeParse({ page: String(MAX_CART_PAGE + 1) }).success).toBe(false)
      expect(GetCartQuerySchema.safeParse({ page: '999999999999' }).success).toBe(false)
      expect(GetCartQuerySchema.safeParse({ limit: '0' }).success).toBe(false)
      expect(GetCartQuerySchema.safeParse({ limit: '101' }).success).toBe(false)
    })
  })

  describe('GetCartItemParamsSchema', () => {
    it('coerces positive INT4 cartItemId and rejects invalid or unknown params', () => {
      expect(GetCartItemParamsSchema.parse({ cartItemId: '5' })).toEqual({ cartItemId: 5 })
      expect(GetCartItemParamsSchema.parse({ cartItemId: String(MAX_INT4) })).toEqual({ cartItemId: MAX_INT4 })

      expect(GetCartItemParamsSchema.safeParse({ cartItemId: '0' }).success).toBe(false)
      expect(GetCartItemParamsSchema.safeParse({ cartItemId: '-1' }).success).toBe(false)
      expect(GetCartItemParamsSchema.safeParse({ cartItemId: 'abc' }).success).toBe(false)
      expect(GetCartItemParamsSchema.safeParse({ cartItemId: '' }).success).toBe(false)
      expect(GetCartItemParamsSchema.safeParse({ cartItemId: String(MAX_INT4 + 1) }).success).toBe(false)
      expect(GetCartItemParamsSchema.safeParse({ cartItemId: '5', extra: 'x' }).success).toBe(false)
    })
  })

  describe('AddToCartBodySchema and UpdateCartItemBodySchema', () => {
    it('accepts valid positive INT4 skuId and quantity', () => {
      expect(AddToCartBodySchema.parse({ skuId: 1, quantity: 2 })).toEqual({ skuId: 1, quantity: 2 })
      expect(UpdateCartItemBodySchema.parse({ skuId: MAX_INT4, quantity: MAX_INT4 })).toEqual({
        skuId: MAX_INT4,
        quantity: MAX_INT4,
      })
    })

    it('rejects zero, negative, float, string, overflow, and extra fields', () => {
      for (const schema of [AddToCartBodySchema, UpdateCartItemBodySchema]) {
        expect(schema.safeParse({ skuId: 0, quantity: 1 }).success).toBe(false)
        expect(schema.safeParse({ skuId: 1, quantity: 0 }).success).toBe(false)
        expect(schema.safeParse({ skuId: 1, quantity: -1 }).success).toBe(false)
        expect(schema.safeParse({ skuId: 1, quantity: 1.5 }).success).toBe(false)
        expect(schema.safeParse({ skuId: '1', quantity: 1 }).success).toBe(false)
        expect(schema.safeParse({ skuId: MAX_INT4 + 1, quantity: 1 }).success).toBe(false)
        expect(schema.safeParse({ skuId: 1, quantity: MAX_INT4 + 1 }).success).toBe(false)
        expect(schema.safeParse({ skuId: 1, quantity: 1, extra: true }).success).toBe(false)
      }
    })
  })

  describe('DeleteCartBodySchema and DeleteCartResSchema', () => {
    it('accepts 1..100 positive INT4 ids (including duplicates for service-side dedupe)', () => {
      expect(DeleteCartBodySchema.parse({ cartItemIds: [1, 2] })).toEqual({ cartItemIds: [1, 2] })
      expect(DeleteCartBodySchema.parse({ cartItemIds: [1, 1, 2] })).toEqual({ cartItemIds: [1, 1, 2] })

      const maxIds = Array.from({ length: 100 }, (_, i) => i + 1)
      expect(DeleteCartBodySchema.parse({ cartItemIds: maxIds })).toEqual({ cartItemIds: maxIds })
    })

    it('rejects empty array, > 100 ids, non-positive/overflow ids, and extra fields', () => {
      expect(DeleteCartBodySchema.safeParse({ cartItemIds: [] }).success).toBe(false)
      expect(
        DeleteCartBodySchema.safeParse({ cartItemIds: Array.from({ length: 101 }, (_, i) => i + 1) }).success,
      ).toBe(false)
      expect(DeleteCartBodySchema.safeParse({ cartItemIds: [0] }).success).toBe(false)
      expect(DeleteCartBodySchema.safeParse({ cartItemIds: [-5] }).success).toBe(false)
      expect(DeleteCartBodySchema.safeParse({ cartItemIds: [1.5] }).success).toBe(false)
      expect(DeleteCartBodySchema.safeParse({ cartItemIds: [MAX_INT4 + 1] }).success).toBe(false)
      expect(DeleteCartBodySchema.safeParse({ cartItemIds: [1], extra: true }).success).toBe(false)
    })

    it('validates DeleteCartResSchema non-negative integer deletedCount', () => {
      expect(DeleteCartResSchema.parse({ deletedCount: 0 })).toEqual({ deletedCount: 0 })
      expect(DeleteCartResSchema.parse({ deletedCount: 3 })).toEqual({ deletedCount: 3 })
      expect(DeleteCartResSchema.safeParse({ deletedCount: -1 }).success).toBe(false)
      expect(DeleteCartResSchema.safeParse({ deletedCount: 1.5 }).success).toBe(false)
    })
  })

  describe('GetCartResSchema', () => {
    it('accepts shop-grouped items including out-of-stock/overstock SKUs and strips shop PII', () => {
      const now = new Date('2026-12-08T00:00:00.000Z')
      const parsed = GetCartResSchema.parse({
        data: [
          {
            shop: {
              id: 2,
              name: 'Shop A',
              avatar: null,
              email: 'secret@shop.local',
              password: 'hashed-password',
              totpSecret: 'totp-secret',
              phoneNumber: '0900000000',
            },
            cartItems: [
              {
                id: 10,
                quantity: 5,
                skuId: 100,
                userId: 1,
                createdAt: now,
                updatedAt: now,
                sku: {
                  id: 100,
                  value: 'Red-M',
                  price: 250000,
                  stock: 0,
                  image: '',
                  productId: 50,
                  createdById: 2,
                  updatedById: null,
                  deletedById: null,
                  deletedAt: null,
                  createdAt: now,
                  updatedAt: now,
                  product: {
                    id: 50,
                    publishedAt: now,
                    name: 'T-Shirt',
                    basePrice: 250000,
                    virtualPrice: 300000,
                    brandId: 3,
                    images: ['https://cdn.example.com/tshirt.png'],
                    variants: [
                      { value: 'Color', options: ['Red'] },
                      { value: 'Size', options: ['M'] },
                    ],
                    createdById: 2,
                    updatedById: null,
                    deletedById: null,
                    deletedAt: null,
                    createdAt: now,
                    updatedAt: now,
                    productTranslations: [
                      {
                        id: 7,
                        productId: 50,
                        languageId: 'vi',
                        name: 'Ao thun',
                        description: 'Mo ta',
                        createdById: 2,
                        updatedById: null,
                        deletedById: null,
                        deletedAt: null,
                        createdAt: now,
                        updatedAt: now,
                      },
                    ],
                  },
                },
              },
            ],
          },
        ],
        totalItems: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      })

      expect(parsed).toEqual({
        data: [
          {
            shop: { id: 2, name: 'Shop A', avatar: null },
            cartItems: [
              {
                id: 10,
                quantity: 5,
                skuId: 100,
                userId: 1,
                createdAt: now,
                updatedAt: now,
                sku: {
                  id: 100,
                  value: 'Red-M',
                  price: 250000,
                  stock: 0,
                  image: '',
                  productId: 50,
                  createdById: 2,
                  updatedById: null,
                  deletedById: null,
                  deletedAt: null,
                  createdAt: now,
                  updatedAt: now,
                  product: {
                    id: 50,
                    publishedAt: now,
                    name: 'T-Shirt',
                    basePrice: 250000,
                    virtualPrice: 300000,
                    brandId: 3,
                    images: ['https://cdn.example.com/tshirt.png'],
                    variants: [
                      { value: 'Color', options: ['Red'] },
                      { value: 'Size', options: ['M'] },
                    ],
                    createdById: 2,
                    updatedById: null,
                    deletedById: null,
                    deletedAt: null,
                    createdAt: now,
                    updatedAt: now,
                    productTranslations: [
                      {
                        id: 7,
                        productId: 50,
                        languageId: 'vi',
                        name: 'Ao thun',
                        description: 'Mo ta',
                        createdById: 2,
                        updatedById: null,
                        deletedById: null,
                        deletedAt: null,
                        createdAt: now,
                        updatedAt: now,
                      },
                    ],
                  },
                },
              },
            ],
          },
        ],
        totalItems: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      })
    })
  })
})
