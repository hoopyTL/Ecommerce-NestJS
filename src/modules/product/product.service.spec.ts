import { Test, TestingModule } from '@nestjs/testing'
import { ALL_LANGUAGE_CODE, OrderBy, SortBy } from 'src/shared/constants/other.constant'
import { NotFoundRecordException } from 'src/shared/error'
import { PrismaService } from 'src/shared/services/prisma.service'
import { ProductRepo } from './product.repo'
import { ProductService } from './product.service'

describe('ProductService & ProductRepo (read)', () => {
  let service: ProductService
  let productRepo: {
    list: jest.Mock
    findDetailById: jest.Mock
  }

  beforeEach(async () => {
    productRepo = {
      list: jest.fn(),
      findDetailById: jest.fn(),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductService,
        {
          provide: ProductRepo,
          useValue: productRepo,
        },
      ],
    }).compile()

    service = module.get<ProductService>(ProductService)
  })

  it('always enforces isPublic: true on storefront list', async () => {
    const expected = { data: [], totalItems: 0, page: 1, limit: 10, totalPages: 0 }
    productRepo.list.mockResolvedValue(expected)

    const query = {
      page: 1,
      limit: 10,
      name: 'Shirt',
      brandIds: [1],
      categories: [2],
      minPrice: 10000,
      maxPrice: 200000,
      createdById: 7,
      orderBy: OrderBy.Price,
      sortBy: SortBy.Asc,
    }
    const result = await service.list(query, 'vi')

    expect(productRepo.list).toHaveBeenCalledWith({
      ...query,
      isPublic: true,
      languageId: 'vi',
    })
    expect(result).toEqual(expected)
  })

  it('always enforces isPublicOnly: true on storefront detail and throws 404 when missing', async () => {
    const detail = { id: 1, name: 'Shirt' }
    productRepo.findDetailById.mockResolvedValueOnce(detail).mockResolvedValueOnce(null)

    await expect(service.getDetail(1, 'en')).resolves.toEqual(detail)
    expect(productRepo.findDetailById).toHaveBeenCalledWith({
      id: 1,
      languageId: 'en',
      isPublicOnly: true,
    })

    await expect(service.getDetail(999, 'en')).rejects.toBe(NotFoundRecordException)
  })

  describe('ProductRepo query construction', () => {
    it('combines isPublic=false and multilingual name filter via where.AND without overwriting OR, uses lightweight list include, and sorts by sale + id desc', async () => {
      const count = jest.fn().mockResolvedValue(2)
      const findMany = jest.fn().mockResolvedValue([])
      const prismaMock = {
        product: { count, findMany },
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)
      const result = await repo.list({
        page: 2,
        limit: 5,
        name: 'Áo',
        brandIds: [1, 2],
        categories: [10],
        minPrice: 50000,
        maxPrice: 300000,
        createdById: 42,
        orderBy: OrderBy.Sale,
        sortBy: SortBy.Desc,
        isPublic: false,
        languageId: 'vi',
      })

      expect(result).toEqual({ data: [], totalItems: 2, totalPages: 1, page: 2, limit: 5 })

      const findManyArgs = (
        findMany.mock.calls[0] as [
          {
            where: {
              deletedAt: null
              createdById: number
              brandId: { in: number[] }
              categories: { some: { id: { in: number[] }; deletedAt: null } }
              basePrice: { gte: number; lte: number }
              AND: Array<Record<string, unknown>>
            }
            skip: number
            take: number
            orderBy: Array<Record<string, unknown>>
            include: Record<string, unknown>
          },
        ]
      )[0]

      expect(findManyArgs.skip).toBe(5)
      expect(findManyArgs.take).toBe(5)
      expect(findManyArgs.where.deletedAt).toBeNull()
      expect(findManyArgs.where.createdById).toBe(42)
      expect(findManyArgs.where.brandId).toEqual({ in: [1, 2] })
      expect(findManyArgs.where.categories).toEqual({ some: { id: { in: [10] }, deletedAt: null } })
      expect(findManyArgs.where.basePrice).toEqual({ gte: 50000, lte: 300000 })
      expect(findManyArgs.where.AND).toHaveLength(2)
      expect(findManyArgs.orderBy).toEqual([{ orders: { _count: 'desc' } }, { id: 'desc' }])
      // Must NOT include skus, brand, categories, or createdBy on paginated list
      expect(Object.keys(findManyArgs.include)).toEqual(['productTranslations'])
      expect(findManyArgs.include.productTranslations).toEqual({ where: { languageId: 'vi', deletedAt: null } })
    })

    it('restricts createdBy to id/name/avatar, filters soft-deleted SKUs & categories, and supports ALL_LANGUAGE_CODE on detail', async () => {
      const findFirst = jest.fn().mockResolvedValue(null)
      const prismaMock = {
        product: { findFirst },
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)
      await repo.findDetailById({ id: 9, languageId: ALL_LANGUAGE_CODE, isPublicOnly: true })

      const args = (
        findFirst.mock.calls[0] as [
          {
            where: { id: number; deletedAt: null; publishedAt: { not: null; lte: Date } }
            include: {
              productTranslations: { where: { deletedAt: null } }
              skus: { where: { deletedAt: null }; orderBy: { id: 'asc' } }
              brand: { include: { brandTranslations: { where: { deletedAt: null } } } }
              categories: {
                where: { deletedAt: null }
                include: { categoryTranslations: { where: { deletedAt: null } } }
              }
              createdBy: { select: { id: true; name: true; avatar: true } }
            }
          },
        ]
      )[0]

      expect(args.where.id).toBe(9)
      expect(args.where.deletedAt).toBeNull()
      expect(args.where.publishedAt.not).toBeNull()
      expect(args.where.publishedAt.lte).toBeInstanceOf(Date)
      expect(args.include.createdBy).toEqual({ select: { id: true, name: true, avatar: true } })
      expect(args.include.skus).toEqual({ where: { deletedAt: null }, orderBy: { id: 'asc' } })
      expect(args.include.categories).toEqual({
        where: { deletedAt: null },
        include: { categoryTranslations: { where: { deletedAt: null } } },
      })
      expect(args.include.productTranslations).toEqual({ where: { deletedAt: null } })
    })
  })
})
