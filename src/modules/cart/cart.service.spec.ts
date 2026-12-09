import { Prisma } from '@prisma/client'
import { Test, TestingModule } from '@nestjs/testing'
import { ALL_LANGUAGE_CODE } from 'src/shared/constants/other.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import {
  CannotAddOwnProductToCartException,
  DifferentProductSKUException,
  InvalidQuantityException,
  NotFoundCartItemException,
  NotFoundProductException,
  NotFoundSKUException,
  OutOfStockSKUException,
} from './cart.error'
import { CART_MUTATION_LOCK_NAMESPACE, CartRepo } from './cart.repo'
import { CartService } from './cart.service'

describe('CartService & CartRepo', () => {
  let service: CartService
  let cartRepo: {
    list: jest.Mock
    create: jest.Mock
    update: jest.Mock
    delete: jest.Mock
  }

  beforeEach(async () => {
    cartRepo = {
      list: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CartService,
        {
          provide: CartRepo,
          useValue: cartRepo,
        },
      ],
    }).compile()

    service = module.get<CartService>(CartService)
  })

  describe('CartService.getCart', () => {
    it('delegates pagination and language parameters to CartRepo.list', async () => {
      const expected = { data: [], totalItems: 0, page: 1, limit: 10, totalPages: 0 }
      cartRepo.list.mockResolvedValue(expected)

      const result = await service.getCart({
        userId: 7,
        page: 2,
        limit: 5,
        languageId: 'vi',
      })

      expect(cartRepo.list).toHaveBeenCalledWith({
        userId: 7,
        page: 2,
        limit: 5,
        languageId: 'vi',
      })
      expect(result).toEqual(expected)
    })
  })

  describe('CartRepo.list', () => {
    const fixedDate = new Date('2026-12-08T00:00:00.000Z')

    const makeCartItemRow = (params: {
      id: number
      skuId: number
      shopId: number
      shopName: string
      stock: number
    }) => ({
      id: params.id,
      quantity: 2,
      skuId: params.skuId,
      userId: 7,
      createdAt: fixedDate,
      updatedAt: fixedDate,
      sku: {
        id: params.skuId,
        value: `SKU-${params.skuId}`,
        price: 100000,
        stock: params.stock,
        image: '',
        productId: params.shopId * 10,
        createdById: params.shopId,
        updatedById: null,
        deletedById: null,
        deletedAt: null,
        createdAt: fixedDate,
        updatedAt: fixedDate,
        product: {
          id: params.shopId * 10,
          publishedAt: fixedDate,
          name: `Product ${params.shopId}`,
          basePrice: 100000,
          virtualPrice: 120000,
          brandId: 1,
          images: [],
          variants: [],
          createdById: params.shopId,
          updatedById: null,
          deletedById: null,
          deletedAt: null,
          createdAt: fixedDate,
          updatedAt: fixedDate,
          productTranslations: [],
          createdBy: {
            id: params.shopId,
            name: params.shopName,
            avatar: null,
          },
        },
      },
    })

    it('exits early without calling findMany when cart is empty', async () => {
      const $queryRaw = jest
        .fn()
        .mockResolvedValueOnce([{ totalItems: 0 }])
        .mockResolvedValueOnce([])
      const findMany = jest.fn()
      const prismaMock = {
        $queryRaw,
        cartItem: { findMany },
      } as unknown as PrismaService

      const repo = new CartRepo(prismaMock)
      const result = await repo.list({ userId: 7, page: 1, limit: 10, languageId: 'vi' })

      expect(result).toEqual({
        data: [],
        totalItems: 0,
        page: 1,
        limit: 10,
        totalPages: 0,
      })
      expect($queryRaw).toHaveBeenCalledTimes(2)
      expect(findMany).not.toHaveBeenCalled()

      const [countSqlStrings] = $queryRaw.mock.calls[0] as [TemplateStringsArray]
      const [shopIdsSqlStrings] = $queryRaw.mock.calls[1] as [TemplateStringsArray]
      const countSql = countSqlStrings.join(' ')
      const shopIdsSql = shopIdsSqlStrings.join(' ')
      expect(countSql).toContain('COUNT(DISTINCT')
      expect(countSql).toContain('::int')
      expect(shopIdsSql).toContain('MAX(')
      expect(shopIdsSql).toContain('LIMIT')
      expect(shopIdsSql).toContain('OFFSET')
    })

    it('exits early without calling findMany when page > totalPages while preserving totalItems and totalPages', async () => {
      const $queryRaw = jest
        .fn()
        .mockResolvedValueOnce([{ totalItems: 2 }])
        .mockResolvedValueOnce([])
      const findMany = jest.fn()
      const prismaMock = {
        $queryRaw,
        cartItem: { findMany },
      } as unknown as PrismaService

      const repo = new CartRepo(prismaMock)
      const result = await repo.list({ userId: 7, page: 5, limit: 1, languageId: 'vi' })

      expect(result).toEqual({
        data: [],
        totalItems: 2,
        page: 5,
        limit: 1,
        totalPages: 2,
      })
      expect(findMany).not.toHaveBeenCalled()
    })

    it('shares a single now timestamp across Step 1 and Step 2, filters active/published, preserves Step 1 shopIds order, and lifts shop without PII', async () => {
      const $queryRaw = jest
        .fn()
        .mockResolvedValueOnce([{ totalItems: 3 }])
        .mockResolvedValueOnce([{ shopId: 20 }, { shopId: 10 }])

      // Deliberately return Shop 10 before Shop 20 in Step 2 to verify Step 1 order preservation
      const findMany = jest
        .fn()
        .mockResolvedValue([
          makeCartItemRow({ id: 1, skuId: 101, shopId: 10, shopName: 'Shop 10', stock: 5 }),
          makeCartItemRow({ id: 3, skuId: 202, shopId: 20, shopName: 'Shop 20', stock: 0 }),
          makeCartItemRow({ id: 2, skuId: 201, shopId: 20, shopName: 'Shop 20', stock: 1 }),
        ])

      const prismaMock = {
        $queryRaw,
        cartItem: { findMany },
      } as unknown as PrismaService

      const repo = new CartRepo(prismaMock)
      const result = await repo.list({ userId: 7, page: 1, limit: 2, languageId: 'vi' })

      const countNow = ($queryRaw.mock.calls[0] as unknown[]).find((arg): arg is Date => arg instanceof Date)
      const shopsNow = ($queryRaw.mock.calls[1] as unknown[]).find((arg): arg is Date => arg instanceof Date)
      expect(countNow).toBeInstanceOf(Date)
      expect(shopsNow).toBe(countNow)

      const findManyArgs = (
        findMany.mock.calls[0] as [
          {
            where: {
              userId: number
              sku: {
                deletedAt: null
                product: {
                  deletedAt: null
                  publishedAt: { not: null; lte: Date }
                  createdById: { in: number[] }
                }
              }
            }
            include: {
              sku: {
                include: {
                  product: {
                    include: {
                      productTranslations: { where: { languageId?: string; deletedAt: null } }
                      createdBy: { select: { id: true; name: true; avatar: true } }
                    }
                  }
                }
              }
            }
            orderBy: Array<Record<string, string>>
          },
        ]
      )[0]

      expect(findManyArgs.where.userId).toBe(7)
      expect(findManyArgs.where.sku.deletedAt).toBeNull()
      expect(findManyArgs.where.sku.product.deletedAt).toBeNull()
      expect(findManyArgs.where.sku.product.publishedAt.not).toBeNull()
      expect(findManyArgs.where.sku.product.publishedAt.lte).toBe(countNow)
      expect(findManyArgs.where.sku.product.createdById).toEqual({ in: [20, 10] })
      expect(findManyArgs.include.sku.include.product.include.productTranslations).toEqual({
        where: { languageId: 'vi', deletedAt: null },
      })
      expect(findManyArgs.include.sku.include.product.include.createdBy).toEqual({
        select: { id: true, name: true, avatar: true },
      })
      expect(findManyArgs.orderBy).toEqual([{ updatedAt: 'desc' }, { id: 'desc' }])

      expect(result.totalItems).toBe(3)
      expect(result.totalPages).toBe(2)
      expect(result.page).toBe(1)
      expect(result.limit).toBe(2)
      expect(result.data.map((group) => group.shop.id)).toEqual([20, 10])
      expect(result.data[0].cartItems.map((item) => item.id)).toEqual([3, 2])
      expect(result.data[0].cartItems[0].sku.stock).toBe(0)
      expect('createdBy' in result.data[0].cartItems[0].sku.product).toBe(false)
      expect(result.data[1].cartItems.map((item) => item.id)).toEqual([1])
    })

    it('supports ALL_LANGUAGE_CODE and safely skips a shop whose items disappeared between Step 1 and Step 2', async () => {
      const $queryRaw = jest
        .fn()
        .mockResolvedValueOnce([{ totalItems: 2 }])
        .mockResolvedValueOnce([{ shopId: 20 }, { shopId: 10 }])

      const findMany = jest
        .fn()
        .mockResolvedValue([makeCartItemRow({ id: 1, skuId: 101, shopId: 10, shopName: 'Shop 10', stock: 3 })])

      const prismaMock = {
        $queryRaw,
        cartItem: { findMany },
      } as unknown as PrismaService

      const repo = new CartRepo(prismaMock)
      const result = await repo.list({ userId: 7, page: 1, limit: 10, languageId: ALL_LANGUAGE_CODE })

      const findManyArgs = (
        findMany.mock.calls[0] as [
          {
            include: {
              sku: {
                include: {
                  product: {
                    include: {
                      productTranslations: { where: { deletedAt: null; languageId?: string } }
                    }
                  }
                }
              }
            }
          },
        ]
      )[0]

      expect(findManyArgs.include.sku.include.product.include.productTranslations).toEqual({
        where: { deletedAt: null },
      })
      expect(result.data.map((group) => group.shop.id)).toEqual([10])
    })
  })

  describe('CartService.addToCart', () => {
    const fixedDate = new Date('2026-12-08T00:00:00.000Z')
    const sampleCartItem = {
      id: 11,
      quantity: 3,
      skuId: 101,
      userId: 7,
      createdAt: fixedDate,
      updatedAt: fixedDate,
    }

    it('returns the created or updated CartItem when CartRepo.create succeeds', async () => {
      cartRepo.create.mockResolvedValue({ status: 'OK', data: sampleCartItem })

      const result = await service.addToCart({
        userId: 7,
        body: { skuId: 101, quantity: 3 },
      })

      expect(cartRepo.create).toHaveBeenCalledWith({
        userId: 7,
        body: { skuId: 101, quantity: 3 },
      })
      expect(result).toEqual(sampleCartItem)
    })

    it.each([
      ['NOT_FOUND_SKU', NotFoundSKUException],
      ['NOT_FOUND_PRODUCT', NotFoundProductException],
      ['OWN_PRODUCT', CannotAddOwnProductToCartException],
      ['OUT_OF_STOCK', OutOfStockSKUException],
      ['INVALID_QUANTITY', InvalidQuantityException],
    ] as const)('maps repo failure status %s to the corresponding domain exception', async (status, expectedError) => {
      cartRepo.create.mockResolvedValue({ status })

      await expect(
        service.addToCart({
          userId: 7,
          body: { skuId: 101, quantity: 1 },
        }),
      ).rejects.toBe(expectedError)
    })

    it('maps Prisma P2003 foreign key error to NotFoundSKUException', async () => {
      cartRepo.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Foreign key constraint failed', {
          code: 'P2003',
          clientVersion: '6.0.0',
        }),
      )

      await expect(
        service.addToCart({
          userId: 7,
          body: { skuId: 101, quantity: 1 },
        }),
      ).rejects.toBe(NotFoundSKUException)
    })

    it('maps Prisma P2025 record not found error to NotFoundCartItemException', async () => {
      cartRepo.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Record not found', {
          code: 'P2025',
          clientVersion: '6.0.0',
        }),
      )

      await expect(
        service.addToCart({
          userId: 7,
          body: { skuId: 101, quantity: 1 },
        }),
      ).rejects.toBe(NotFoundCartItemException)
    })

    it('rethrows unexpected errors unchanged', async () => {
      const unexpectedError = new Error('Connection reset')
      cartRepo.create.mockRejectedValue(unexpectedError)

      await expect(
        service.addToCart({
          userId: 7,
          body: { skuId: 101, quantity: 1 },
        }),
      ).rejects.toBe(unexpectedError)
    })
  })

  describe('CartRepo.create', () => {
    const pastDate = new Date('2026-01-01T00:00:00.000Z')
    const futureDate = new Date('2099-01-01T00:00:00.000Z')

    const makeTxHarness = () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        $queryRaw: jest.fn().mockResolvedValue([]),
        sKU: {
          findUnique: jest.fn(),
        },
        cartItem: {
          create: jest.fn(),
          update: jest.fn(),
        },
      }
      const $transaction = jest.fn(async <T>(cb: (client: typeof tx) => Promise<T>) => cb(tx))
      const prismaMock = { $transaction } as unknown as PrismaService
      return { prismaMock, $transaction, tx }
    }

    const makeActiveSku = (overrides?: {
      id?: number
      stock?: number
      productId?: number
      product?: Partial<{
        id: number
        deletedAt: Date | null
        publishedAt: Date | null
        createdById: number
      }>
    }) => ({
      id: overrides?.id ?? 101,
      stock: overrides?.stock ?? 5,
      productId: overrides?.productId ?? 50,
      product: {
        id: overrides?.product?.id ?? 50,
        deletedAt: overrides?.product?.deletedAt !== undefined ? overrides.product.deletedAt : null,
        publishedAt: overrides?.product?.publishedAt !== undefined ? overrides.product.publishedAt : pastDate,
        createdById: overrides?.product?.createdById ?? 99,
      },
    })

    it('exports CART_MUTATION_LOCK_NAMESPACE as 1001', () => {
      expect(CART_MUTATION_LOCK_NAMESPACE).toBe(1001)
    })

    it('acquires user advisory lock via $executeRaw before querying SKU/CartItem and creates a new CartItem when none exists', async () => {
      const { prismaMock, $transaction, tx } = makeTxHarness()
      const createdRow = {
        id: 1,
        userId: 7,
        skuId: 101,
        quantity: 2,
        createdAt: pastDate,
        updatedAt: pastDate,
      }
      tx.sKU.findUnique.mockResolvedValue(makeActiveSku({ stock: 5 }))
      tx.$queryRaw.mockResolvedValue([])
      tx.cartItem.create.mockResolvedValue(createdRow)

      const repo = new CartRepo(prismaMock)
      const result = await repo.create({ userId: 7, body: { skuId: 101, quantity: 2 } })

      expect($transaction).toHaveBeenCalledTimes(1)
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1)
      const [lockSqlStrings, ...lockValues] = tx.$executeRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]]
      expect(lockSqlStrings.join(' ')).toContain('pg_advisory_xact_lock')
      expect(lockValues).toEqual(expect.arrayContaining([CART_MUTATION_LOCK_NAMESPACE, 7]))

      expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.sKU.findUnique.mock.invocationCallOrder[0])
      expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.$queryRaw.mock.invocationCallOrder[0])

      const findUniqueArgs = (tx.sKU.findUnique.mock.calls[0] as [{ where: { id: number; deletedAt: null } }])[0]
      expect(findUniqueArgs.where).toEqual({ id: 101, deletedAt: null })

      const [selectSqlStrings] = tx.$queryRaw.mock.calls[0] as [TemplateStringsArray]
      const selectSql = selectSqlStrings.join(' ')
      expect(selectSql).toContain('"CartItem"')
      expect(selectSql).toContain('FOR UPDATE')

      expect(tx.cartItem.create).toHaveBeenCalledWith({
        data: { userId: 7, skuId: 101, quantity: 2 },
      })
      expect(tx.cartItem.update).not.toHaveBeenCalled()
      expect(result).toEqual({ status: 'OK', data: createdRow })
    })

    it('accumulates quantity on existing CartItem when total does not exceed stock', async () => {
      const { prismaMock, tx } = makeTxHarness()
      const updatedRow = {
        id: 12,
        userId: 7,
        skuId: 101,
        quantity: 5,
        createdAt: pastDate,
        updatedAt: pastDate,
      }
      tx.sKU.findUnique.mockResolvedValue(makeActiveSku({ stock: 5 }))
      tx.$queryRaw.mockResolvedValue([{ id: 12, quantity: 2 }])
      tx.cartItem.update.mockResolvedValue(updatedRow)

      const repo = new CartRepo(prismaMock)
      const result = await repo.create({ userId: 7, body: { skuId: 101, quantity: 3 } })

      expect(tx.cartItem.update).toHaveBeenCalledWith({
        where: { id: 12 },
        data: { quantity: 5 },
      })
      expect(tx.cartItem.create).not.toHaveBeenCalled()
      expect(result).toEqual({ status: 'OK', data: updatedRow })
    })

    it('returns INVALID_QUANTITY without writing when requested quantity exceeds stock for a new item', async () => {
      const { prismaMock, tx } = makeTxHarness()
      tx.sKU.findUnique.mockResolvedValue(makeActiveSku({ stock: 4 }))
      tx.$queryRaw.mockResolvedValue([])

      const repo = new CartRepo(prismaMock)
      const result = await repo.create({ userId: 7, body: { skuId: 101, quantity: 5 } })

      expect(result).toEqual({ status: 'INVALID_QUANTITY' })
      expect(tx.cartItem.create).not.toHaveBeenCalled()
      expect(tx.cartItem.update).not.toHaveBeenCalled()
    })

    it('returns INVALID_QUANTITY without writing when existing + added quantity exceeds stock', async () => {
      const { prismaMock, tx } = makeTxHarness()
      tx.sKU.findUnique.mockResolvedValue(makeActiveSku({ stock: 5 }))
      tx.$queryRaw.mockResolvedValue([{ id: 12, quantity: 3 }])

      const repo = new CartRepo(prismaMock)
      const result = await repo.create({ userId: 7, body: { skuId: 101, quantity: 3 } })

      expect(result).toEqual({ status: 'INVALID_QUANTITY' })
      expect(tx.cartItem.create).not.toHaveBeenCalled()
      expect(tx.cartItem.update).not.toHaveBeenCalled()
    })

    it('returns NOT_FOUND_SKU without locking CartItem when SKU does not exist or is soft-deleted', async () => {
      const { prismaMock, tx } = makeTxHarness()
      tx.sKU.findUnique.mockResolvedValue(null)

      const repo = new CartRepo(prismaMock)
      const result = await repo.create({ userId: 7, body: { skuId: 999, quantity: 1 } })

      expect(result).toEqual({ status: 'NOT_FOUND_SKU' })
      expect(tx.$queryRaw).not.toHaveBeenCalled()
    })

    it.each([
      ['soft-deleted product', { deletedAt: pastDate, publishedAt: pastDate }],
      ['draft product (publishedAt is null)', { deletedAt: null, publishedAt: null }],
      ['future scheduled product (publishedAt > now)', { deletedAt: null, publishedAt: futureDate }],
    ])('returns NOT_FOUND_PRODUCT for %s without locking CartItem', async (_label, productOverrides) => {
      const { prismaMock, tx } = makeTxHarness()
      tx.sKU.findUnique.mockResolvedValue(makeActiveSku({ product: productOverrides }))

      const repo = new CartRepo(prismaMock)
      const result = await repo.create({ userId: 7, body: { skuId: 101, quantity: 1 } })

      expect(result).toEqual({ status: 'NOT_FOUND_PRODUCT' })
      expect(tx.$queryRaw).not.toHaveBeenCalled()
    })

    it('returns OWN_PRODUCT before checking OUT_OF_STOCK when user tries to add their own shop SKU', async () => {
      const { prismaMock, tx } = makeTxHarness()
      tx.sKU.findUnique.mockResolvedValue(makeActiveSku({ stock: 0, product: { createdById: 7 } }))

      const repo = new CartRepo(prismaMock)
      const result = await repo.create({ userId: 7, body: { skuId: 101, quantity: 1 } })

      expect(result).toEqual({ status: 'OWN_PRODUCT' })
      expect(tx.$queryRaw).not.toHaveBeenCalled()
    })

    it('returns OUT_OF_STOCK when SKU belongs to another shop and stock < 1', async () => {
      const { prismaMock, tx } = makeTxHarness()
      tx.sKU.findUnique.mockResolvedValue(makeActiveSku({ stock: 0, product: { createdById: 99 } }))

      const repo = new CartRepo(prismaMock)
      const result = await repo.create({ userId: 7, body: { skuId: 101, quantity: 1 } })

      expect(result).toEqual({ status: 'OUT_OF_STOCK' })
      expect(tx.$queryRaw).not.toHaveBeenCalled()
    })
  })

  describe('CartService.updateCartItem', () => {
    const fixedDate = new Date('2026-12-09T00:00:00.000Z')
    const sampleCartItem = {
      id: 20,
      quantity: 5,
      skuId: 202,
      userId: 7,
      createdAt: fixedDate,
      updatedAt: fixedDate,
    }

    it('returns the updated or merged CartItem when CartRepo.update succeeds', async () => {
      cartRepo.update.mockResolvedValue({ status: 'OK', data: sampleCartItem })

      const result = await service.updateCartItem({
        userId: 7,
        cartItemId: 10,
        body: { skuId: 202, quantity: 3 },
      })

      expect(cartRepo.update).toHaveBeenCalledWith({
        userId: 7,
        cartItemId: 10,
        body: { skuId: 202, quantity: 3 },
      })
      expect(result).toEqual(sampleCartItem)
    })

    it.each([
      ['NOT_FOUND_CART_ITEM', NotFoundCartItemException],
      ['NOT_FOUND_SKU', NotFoundSKUException],
      ['NOT_FOUND_PRODUCT', NotFoundProductException],
      ['DIFFERENT_PRODUCT_SKU', DifferentProductSKUException],
      ['OWN_PRODUCT', CannotAddOwnProductToCartException],
      ['OUT_OF_STOCK', OutOfStockSKUException],
      ['INVALID_QUANTITY', InvalidQuantityException],
    ] as const)('maps repo failure status %s to the corresponding domain exception', async (status, expectedError) => {
      cartRepo.update.mockResolvedValue({ status })

      await expect(
        service.updateCartItem({
          userId: 7,
          cartItemId: 10,
          body: { skuId: 202, quantity: 1 },
        }),
      ).rejects.toBe(expectedError)
    })

    it('maps Prisma P2025 record not found error to NotFoundCartItemException', async () => {
      cartRepo.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Record not found', {
          code: 'P2025',
          clientVersion: '6.0.0',
        }),
      )

      await expect(
        service.updateCartItem({
          userId: 7,
          cartItemId: 10,
          body: { skuId: 202, quantity: 1 },
        }),
      ).rejects.toBe(NotFoundCartItemException)
    })

    it('maps Prisma P2003 foreign key error to NotFoundSKUException', async () => {
      cartRepo.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Foreign key constraint failed', {
          code: 'P2003',
          clientVersion: '6.0.0',
        }),
      )

      await expect(
        service.updateCartItem({
          userId: 7,
          cartItemId: 10,
          body: { skuId: 202, quantity: 1 },
        }),
      ).rejects.toBe(NotFoundSKUException)
    })

    it('rethrows unexpected errors unchanged', async () => {
      const unexpectedError = new Error('Transaction aborted')
      cartRepo.update.mockRejectedValue(unexpectedError)

      await expect(
        service.updateCartItem({
          userId: 7,
          cartItemId: 10,
          body: { skuId: 202, quantity: 1 },
        }),
      ).rejects.toBe(unexpectedError)
    })
  })

  describe('CartRepo.update', () => {
    const pastDate = new Date('2026-01-01T00:00:00.000Z')

    const makeUpdateTxHarness = () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        $queryRaw: jest.fn().mockResolvedValue([]),
        sKU: {
          findUnique: jest.fn(),
          findFirst: jest.fn(),
        },
        cartItem: {
          update: jest.fn(),
          delete: jest.fn(),
        },
      }
      const $transaction = jest.fn(async <T>(cb: (client: typeof tx) => Promise<T>) => cb(tx))
      const prismaMock = { $transaction } as unknown as PrismaService
      return { prismaMock, $transaction, tx }
    }

    const makeActiveSku = (overrides?: {
      id?: number
      stock?: number
      productId?: number
      product?: Partial<{
        id: number
        deletedAt: Date | null
        publishedAt: Date | null
        createdById: number
      }>
    }) => {
      const productId = overrides?.productId ?? 50
      return {
        id: overrides?.id ?? 101,
        stock: overrides?.stock ?? 5,
        productId,
        product: {
          id: overrides?.product?.id ?? productId,
          deletedAt: overrides?.product?.deletedAt !== undefined ? overrides.product.deletedAt : null,
          publishedAt: overrides?.product?.publishedAt !== undefined ? overrides.product.publishedAt : pastDate,
          createdById: overrides?.product?.createdById ?? 99,
        },
      }
    }

    it('acquires advisory lock and locks candidate CartItem rows with ORDER BY id ASC FOR UPDATE, returning NOT_FOUND_CART_ITEM before querying SKU when item is missing or owned by another user', async () => {
      const { prismaMock, $transaction, tx } = makeUpdateTxHarness()
      // Only another row with matching target skuId is returned; cartItemId 10 is absent
      tx.$queryRaw.mockResolvedValue([{ id: 20, skuId: 202, quantity: 2 }])

      const repo = new CartRepo(prismaMock)
      const result = await repo.update({ userId: 7, cartItemId: 10, body: { skuId: 202, quantity: 1 } })

      expect($transaction).toHaveBeenCalledTimes(1)
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1)
      const [lockSqlStrings, ...lockValues] = tx.$executeRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]]
      expect(lockSqlStrings.join(' ')).toContain('pg_advisory_xact_lock')
      expect(lockValues).toEqual(expect.arrayContaining([CART_MUTATION_LOCK_NAMESPACE, 7]))

      expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.$queryRaw.mock.invocationCallOrder[0])

      const [selectSqlStrings] = tx.$queryRaw.mock.calls[0] as [TemplateStringsArray]
      const selectSql = selectSqlStrings.join(' ')
      expect(selectSql).toContain('"CartItem"')
      expect(selectSql).toContain('ORDER BY id ASC')
      expect(selectSql).toContain('FOR UPDATE')

      expect(result).toEqual({ status: 'NOT_FOUND_CART_ITEM' })
      expect(tx.sKU.findUnique).not.toHaveBeenCalled()
      expect(tx.sKU.findFirst).not.toHaveBeenCalled()
      expect(tx.cartItem.update).not.toHaveBeenCalled()
      expect(tx.cartItem.delete).not.toHaveBeenCalled()
    })

    it('updates quantity on same SKU without querying currentSku, allowing reduction from overstock to <= stock', async () => {
      const { prismaMock, tx } = makeUpdateTxHarness()
      const updatedRow = {
        id: 10,
        userId: 7,
        skuId: 101,
        quantity: 3,
        createdAt: pastDate,
        updatedAt: pastDate,
      }
      // Existing cart row is currently overstocked (10 > stock 4), user reduces to 3 <= 4
      tx.$queryRaw.mockResolvedValue([{ id: 10, skuId: 101, quantity: 10 }])
      tx.sKU.findUnique.mockResolvedValue(makeActiveSku({ id: 101, stock: 4, productId: 50 }))
      tx.cartItem.update.mockResolvedValue(updatedRow)

      const repo = new CartRepo(prismaMock)
      const result = await repo.update({ userId: 7, cartItemId: 10, body: { skuId: 101, quantity: 3 } })

      expect(tx.sKU.findUnique).toHaveBeenCalledTimes(1)
      expect(tx.cartItem.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: { skuId: 101, quantity: 3 },
      })
      expect(tx.cartItem.delete).not.toHaveBeenCalled()
      expect(result).toEqual({ status: 'OK', data: updatedRow })
    })

    it('returns INVALID_QUANTITY without writing when updated quantity exceeds stock on same SKU', async () => {
      const { prismaMock, tx } = makeUpdateTxHarness()
      tx.$queryRaw.mockResolvedValue([{ id: 10, skuId: 101, quantity: 2 }])
      tx.sKU.findUnique.mockResolvedValue(makeActiveSku({ id: 101, stock: 4, productId: 50 }))

      const repo = new CartRepo(prismaMock)
      const result = await repo.update({ userId: 7, cartItemId: 10, body: { skuId: 101, quantity: 5 } })

      expect(result).toEqual({ status: 'INVALID_QUANTITY' })
      expect(tx.cartItem.update).not.toHaveBeenCalled()
      expect(tx.cartItem.delete).not.toHaveBeenCalled()
    })

    it('returns OUT_OF_STOCK when same SKU stock is 0', async () => {
      const { prismaMock, tx } = makeUpdateTxHarness()
      tx.$queryRaw.mockResolvedValue([{ id: 10, skuId: 101, quantity: 2 }])
      tx.sKU.findUnique.mockResolvedValue(makeActiveSku({ id: 101, stock: 0, productId: 50 }))

      const repo = new CartRepo(prismaMock)
      const result = await repo.update({ userId: 7, cartItemId: 10, body: { skuId: 101, quantity: 1 } })

      expect(result).toEqual({ status: 'OUT_OF_STOCK' })
      expect(tx.cartItem.update).not.toHaveBeenCalled()
      expect(tx.cartItem.delete).not.toHaveBeenCalled()
    })

    it('switches to another active SKU of the same Product (including away from a soft-deleted old SKU without filtering deletedAt on currentSku)', async () => {
      const { prismaMock, tx } = makeUpdateTxHarness()
      const updatedRow = {
        id: 10,
        userId: 7,
        skuId: 102,
        quantity: 2,
        createdAt: pastDate,
        updatedAt: pastDate,
      }
      tx.$queryRaw.mockResolvedValue([{ id: 10, skuId: 101, quantity: 1 }])
      tx.sKU.findUnique
        .mockResolvedValueOnce({ productId: 50 })
        .mockResolvedValueOnce(makeActiveSku({ id: 102, stock: 5, productId: 50 }))
      tx.cartItem.update.mockResolvedValue(updatedRow)

      const repo = new CartRepo(prismaMock)
      const result = await repo.update({ userId: 7, cartItemId: 10, body: { skuId: 102, quantity: 2 } })

      expect(tx.sKU.findUnique).toHaveBeenCalledTimes(2)
      const currentSkuLookupArgs = (
        tx.sKU.findUnique.mock.calls[0] as [{ where: Record<string, unknown>; select: Record<string, unknown> }]
      )[0]
      expect(currentSkuLookupArgs.where).toEqual({ id: 101 })
      expect('deletedAt' in currentSkuLookupArgs.where).toBe(false)
      expect(currentSkuLookupArgs.select).toEqual({ productId: true })

      expect(tx.cartItem.update).toHaveBeenCalledWith({
        where: { id: 10 },
        data: { skuId: 102, quantity: 2 },
      })
      expect(tx.cartItem.delete).not.toHaveBeenCalled()
      expect(result).toEqual({ status: 'OK', data: updatedRow })
    })

    it('returns DIFFERENT_PRODUCT_SKU before OWN_PRODUCT and OUT_OF_STOCK when switching to a SKU of another Product', async () => {
      const { prismaMock, tx } = makeUpdateTxHarness()
      tx.$queryRaw.mockResolvedValue([{ id: 10, skuId: 101, quantity: 1 }])
      tx.sKU.findUnique
        .mockResolvedValueOnce({ productId: 50 })
        // Different product (60), AND owned by userId (7), AND stock 0 -> must still return DIFFERENT_PRODUCT_SKU first
        .mockResolvedValueOnce(makeActiveSku({ id: 202, stock: 0, productId: 60, product: { id: 60, createdById: 7 } }))

      const repo = new CartRepo(prismaMock)
      const result = await repo.update({ userId: 7, cartItemId: 10, body: { skuId: 202, quantity: 1 } })

      expect(result).toEqual({ status: 'DIFFERENT_PRODUCT_SKU' })
      expect(tx.cartItem.update).not.toHaveBeenCalled()
      expect(tx.cartItem.delete).not.toHaveBeenCalled()
    })

    it('returns NOT_FOUND_PRODUCT before DIFFERENT_PRODUCT_SKU when target SKU belongs to a soft-deleted or unpublished different Product', async () => {
      const { prismaMock, tx } = makeUpdateTxHarness()
      tx.$queryRaw.mockResolvedValue([{ id: 10, skuId: 101, quantity: 1 }])
      tx.sKU.findUnique
        .mockResolvedValueOnce({ productId: 50 })
        .mockResolvedValueOnce(
          makeActiveSku({ id: 202, stock: 5, productId: 60, product: { id: 60, publishedAt: null } }),
        )

      const repo = new CartRepo(prismaMock)
      const result = await repo.update({ userId: 7, cartItemId: 10, body: { skuId: 202, quantity: 1 } })

      expect(result).toEqual({ status: 'NOT_FOUND_PRODUCT' })
      expect(tx.cartItem.update).not.toHaveBeenCalled()
      expect(tx.cartItem.delete).not.toHaveBeenCalled()
    })

    it('atomically auto-merges into existing target CartItem of the same Product by deleting source row before updating target row', async () => {
      const { prismaMock, tx } = makeUpdateTxHarness()
      const mergedRow = {
        id: 20,
        userId: 7,
        skuId: 102,
        quantity: 5,
        createdAt: pastDate,
        updatedAt: pastDate,
      }
      tx.$queryRaw.mockResolvedValue([
        { id: 10, skuId: 101, quantity: 2 },
        { id: 20, skuId: 102, quantity: 2 },
      ])
      tx.sKU.findUnique
        .mockResolvedValueOnce({ productId: 50 })
        .mockResolvedValueOnce(makeActiveSku({ id: 102, stock: 5, productId: 50 }))
      tx.cartItem.delete.mockResolvedValue({ id: 10 })
      tx.cartItem.update.mockResolvedValue(mergedRow)

      const repo = new CartRepo(prismaMock)
      const result = await repo.update({ userId: 7, cartItemId: 10, body: { skuId: 102, quantity: 3 } })

      expect(tx.cartItem.delete).toHaveBeenCalledWith({ where: { id: 10 } })
      expect(tx.cartItem.update).toHaveBeenCalledWith({
        where: { id: 20 },
        data: { quantity: 5 },
      })
      expect(tx.cartItem.delete.mock.invocationCallOrder[0]).toBeLessThan(
        tx.cartItem.update.mock.invocationCallOrder[0],
      )
      expect(result).toEqual({ status: 'OK', data: mergedRow })
    })

    it('returns INVALID_QUANTITY without calling delete or update when auto-merge total exceeds stock', async () => {
      const { prismaMock, tx } = makeUpdateTxHarness()
      tx.$queryRaw.mockResolvedValue([
        { id: 10, skuId: 101, quantity: 2 },
        { id: 20, skuId: 102, quantity: 2 },
      ])
      tx.sKU.findUnique
        .mockResolvedValueOnce({ productId: 50 })
        .mockResolvedValueOnce(makeActiveSku({ id: 102, stock: 5, productId: 50 }))

      const repo = new CartRepo(prismaMock)
      const result = await repo.update({ userId: 7, cartItemId: 10, body: { skuId: 102, quantity: 4 } })

      expect(result).toEqual({ status: 'INVALID_QUANTITY' })
      expect(tx.cartItem.delete).not.toHaveBeenCalled()
      expect(tx.cartItem.update).not.toHaveBeenCalled()
    })

    it('propagates failure when tx.cartItem.update rejects after tx.cartItem.delete so $transaction rolls back completely', async () => {
      const { prismaMock, tx } = makeUpdateTxHarness()
      const updateError = new Error('Simulated DB update failure mid-merge')
      tx.$queryRaw.mockResolvedValue([
        { id: 10, skuId: 101, quantity: 2 },
        { id: 20, skuId: 102, quantity: 2 },
      ])
      tx.sKU.findUnique
        .mockResolvedValueOnce({ productId: 50 })
        .mockResolvedValueOnce(makeActiveSku({ id: 102, stock: 5, productId: 50 }))
      tx.cartItem.delete.mockResolvedValue({ id: 10 })
      tx.cartItem.update.mockRejectedValue(updateError)

      const repo = new CartRepo(prismaMock)
      await expect(repo.update({ userId: 7, cartItemId: 10, body: { skuId: 102, quantity: 3 } })).rejects.toBe(
        updateError,
      )
      expect(tx.cartItem.delete).toHaveBeenCalledWith({ where: { id: 10 } })
      expect(tx.cartItem.update).toHaveBeenCalledWith({ where: { id: 20 }, data: { quantity: 5 } })
    })
  })

  describe('CartService.deleteCart', () => {
    it('delegates userId and cartItemIds to CartRepo.delete and maps count to deletedCount', async () => {
      cartRepo.delete.mockResolvedValue({ count: 2 })

      const result = await service.deleteCart({
        userId: 7,
        body: { cartItemIds: [1, 2] },
      })

      expect(cartRepo.delete).toHaveBeenCalledWith({
        userId: 7,
        cartItemIds: [1, 2],
      })
      expect(result).toEqual({ deletedCount: 2 })
    })

    it('returns deletedCount 0 when no requested items belong to the user', async () => {
      cartRepo.delete.mockResolvedValue({ count: 0 })

      const result = await service.deleteCart({
        userId: 7,
        body: { cartItemIds: [999] },
      })

      expect(cartRepo.delete).toHaveBeenCalledWith({
        userId: 7,
        cartItemIds: [999],
      })
      expect(result).toEqual({ deletedCount: 0 })
    })
  })

  describe('CartRepo.delete', () => {
    const makeDeleteTxHarness = () => {
      const tx = {
        $executeRaw: jest.fn().mockResolvedValue(1),
        cartItem: {
          deleteMany: jest.fn(),
        },
      }
      const $transaction = jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx))
      const prismaMock = {
        $transaction,
      } as unknown as PrismaService

      return { prismaMock, $transaction, tx }
    }

    it('opens $transaction, acquires advisory lock before deleting user-scoped cart items, and returns count', async () => {
      const { prismaMock, $transaction, tx } = makeDeleteTxHarness()
      tx.cartItem.deleteMany.mockResolvedValue({ count: 2 })

      const repo = new CartRepo(prismaMock)
      const result = await repo.delete({ userId: 7, cartItemIds: [1, 2] })

      expect($transaction).toHaveBeenCalledTimes(1)
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1)
      const [lockSqlStrings, ...lockValues] = tx.$executeRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]]
      expect(lockSqlStrings.join(' ')).toContain('pg_advisory_xact_lock')
      expect(lockValues).toEqual(expect.arrayContaining([CART_MUTATION_LOCK_NAMESPACE, 7]))

      expect(tx.cartItem.deleteMany).toHaveBeenCalledWith({
        where: {
          id: { in: [1, 2] },
          userId: 7,
        },
      })
      expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.cartItem.deleteMany.mock.invocationCallOrder[0],
      )
      expect(result).toEqual({ count: 2 })
    })

    it('deduplicates duplicate cartItemIds before deleting', async () => {
      const { prismaMock, tx } = makeDeleteTxHarness()
      tx.cartItem.deleteMany.mockResolvedValue({ count: 2 })

      const repo = new CartRepo(prismaMock)
      const result = await repo.delete({ userId: 7, cartItemIds: [3, 3, 5, 3] })

      expect(tx.cartItem.deleteMany).toHaveBeenCalledWith({
        where: {
          id: { in: [3, 5] },
          userId: 7,
        },
      })
      expect(result).toEqual({ count: 2 })
    })

    it('returns { count: 0 } without opening $transaction or acquiring advisory lock when cartItemIds is empty', async () => {
      const { prismaMock, $transaction, tx } = makeDeleteTxHarness()

      const repo = new CartRepo(prismaMock)
      const result = await repo.delete({ userId: 7, cartItemIds: [] })

      expect(result).toEqual({ count: 0 })
      expect($transaction).not.toHaveBeenCalled()
      expect(tx.$executeRaw).not.toHaveBeenCalled()
      expect(tx.cartItem.deleteMany).not.toHaveBeenCalled()
    })
  })
})
