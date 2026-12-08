import { Test, TestingModule } from '@nestjs/testing'
import { ALL_LANGUAGE_CODE } from 'src/shared/constants/other.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { CartRepo } from './cart.repo'
import { CartService } from './cart.service'

describe('CartService & CartRepo', () => {
  let service: CartService
  let cartRepo: {
    list: jest.Mock
  }

  beforeEach(async () => {
    cartRepo = {
      list: jest.fn(),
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
})
