import { Test, TestingModule } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { OrderBy, SortBy } from 'src/shared/constants/other.constant'
import { ForbiddenAccessException, NotFoundRecordException } from 'src/shared/error'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { PrismaService } from 'src/shared/services/prisma.service'
import { ManageProductService } from './manage-product.service'
import { SKUValueAlreadyExistsException } from './product.error'
import { CreateProductBodyType, GetManageProductsQueryType } from './product.model'
import { ProductRepo } from './product.repo'

describe('ManageProductService', () => {
  let service: ManageProductService
  let productRepo: {
    list: jest.Mock
    findDetailById: jest.Mock
    findActiveBrandById: jest.Mock
    countActiveCategories: jest.Mock
    create: jest.Mock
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

  const baseQuery: GetManageProductsQueryType = {
    page: 1,
    limit: 10,
    orderBy: OrderBy.CreatedAt,
    sortBy: SortBy.Desc,
  }

  const emptyListResult = {
    data: [],
    totalItems: 0,
    page: 1,
    limit: 10,
    totalPages: 0,
  }

  const createPrismaKnownError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError('Prisma error', {
      code,
      clientVersion: '6.0.0',
    })

  const createPayload: CreateProductBodyType = {
    name: 'Classic Polo',
    publishedAt: null,
    basePrice: 150000,
    virtualPrice: 200000,
    brandId: 5,
    images: ['https://cdn.example.com/polo.jpg'],
    categories: [1, 2],
    variants: [{ value: 'Size', options: ['M', 'L'] }],
    skus: [
      { value: 'M', price: 150000, stock: 10, image: 'https://cdn.example.com/polo-m.jpg' },
      { value: 'L', price: 160000, stock: 5, image: 'https://cdn.example.com/polo-l.jpg' },
    ],
  }

  beforeEach(async () => {
    productRepo = {
      list: jest.fn(),
      findDetailById: jest.fn(),
      findActiveBrandById: jest.fn(),
      countActiveCategories: jest.fn(),
      create: jest.fn(),
    }
    sharedUserRepository = {
      findUnique: jest.fn(),
    }
    sharedRoleRepository = {
      getAdminRoleId: jest.fn().mockResolvedValue(ADMIN_ROLE_ID),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ManageProductService,
        {
          provide: ProductRepo,
          useValue: productRepo,
        },
        {
          provide: SharedUserRepository,
          useValue: sharedUserRepository,
        },
        {
          provide: SharedRoleRepository,
          useValue: sharedRoleRepository,
        },
      ],
    }).compile()

    service = module.get<ManageProductService>(ManageProductService)
  })

  describe('list', () => {
    it('allows Admin to list products across all shops without createdById filter and preserves isPublic', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
      productRepo.list.mockResolvedValue(emptyListResult)

      const query: GetManageProductsQueryType = {
        ...baseQuery,
        isPublic: false,
        name: 'Draft',
      }
      const result = await service.list({ query, actorUserId: ADMIN_USER_ID, languageId: 'vi' })

      expect(sharedUserRepository.findUnique).toHaveBeenCalledWith({ id: ADMIN_USER_ID })
      expect(sharedRoleRepository.getAdminRoleId).toHaveBeenCalledTimes(1)
      expect(productRepo.list).toHaveBeenCalledWith({
        ...query,
        createdById: undefined,
        languageId: 'vi',
      })
      expect(result).toEqual(emptyListResult)
    })

    it('allows Admin to filter products by any shop createdById', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
      productRepo.list.mockResolvedValue(emptyListResult)

      const query: GetManageProductsQueryType = {
        ...baseQuery,
        createdById: SELLER_B_ID,
      }
      await service.list({ query, actorUserId: ADMIN_USER_ID, languageId: 'en' })

      expect(productRepo.list).toHaveBeenCalledWith({
        ...query,
        createdById: SELLER_B_ID,
        languageId: 'en',
      })
    })

    it('forces createdById to actorUserId when Seller omits createdById', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      productRepo.list.mockResolvedValue(emptyListResult)

      const query: GetManageProductsQueryType = {
        ...baseQuery,
        isPublic: false,
      }
      await service.list({ query, actorUserId: SELLER_A_ID, languageId: 'vi' })

      expect(productRepo.list).toHaveBeenCalledWith({
        ...query,
        createdById: SELLER_A_ID,
        languageId: 'vi',
      })
    })

    it('allows Seller when createdById matches actorUserId', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
      productRepo.list.mockResolvedValue(emptyListResult)

      const query: GetManageProductsQueryType = {
        ...baseQuery,
        createdById: SELLER_A_ID,
      }
      await service.list({ query, actorUserId: SELLER_A_ID, languageId: 'vi' })

      expect(productRepo.list).toHaveBeenCalledWith({
        ...query,
        createdById: SELLER_A_ID,
        languageId: 'vi',
      })
    })

    it('rejects with 403 ForbiddenAccessException when Seller passes another shop createdById', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })

      const query: GetManageProductsQueryType = {
        ...baseQuery,
        createdById: SELLER_B_ID,
      }

      await expect(service.list({ query, actorUserId: SELLER_A_ID, languageId: 'vi' })).rejects.toBe(
        ForbiddenAccessException,
      )
      expect(productRepo.list).not.toHaveBeenCalled()
    })

    it('rejects with 403 ForbiddenAccessException when actor is missing or soft-deleted in live DB', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(null)

      await expect(service.list({ query: baseQuery, actorUserId: SELLER_A_ID, languageId: 'vi' })).rejects.toBe(
        ForbiddenAccessException,
      )
      expect(productRepo.list).not.toHaveBeenCalled()
    })
  })

  describe('getDetail', () => {
    it('always queries with isPublicOnly: false and throws 404 NotFoundRecordException when missing', async () => {
      productRepo.findDetailById.mockResolvedValue(null)

      await expect(service.getDetail({ productId: 999, actorUserId: SELLER_A_ID, languageId: 'vi' })).rejects.toBe(
        NotFoundRecordException,
      )

      expect(productRepo.findDetailById).toHaveBeenCalledWith({
        id: 999,
        languageId: 'vi',
        isPublicOnly: false,
      })
      expect(sharedUserRepository.findUnique).not.toHaveBeenCalled()
      expect(sharedRoleRepository.getAdminRoleId).not.toHaveBeenCalled()
    })

    it('returns draft or published product detail directly to its owner with 0 live DB admin queries', async () => {
      const draftDetail = {
        id: 101,
        name: 'Draft Product',
        publishedAt: null,
        createdById: SELLER_A_ID,
      }
      productRepo.findDetailById.mockResolvedValue(draftDetail)

      const result = await service.getDetail({
        productId: 101,
        actorUserId: SELLER_A_ID,
        languageId: 'vi',
      })

      expect(result).toEqual(draftDetail)
      expect(productRepo.findDetailById).toHaveBeenCalledWith({
        id: 101,
        languageId: 'vi',
        isPublicOnly: false,
      })
      expect(sharedUserRepository.findUnique).not.toHaveBeenCalled()
      expect(sharedRoleRepository.getAdminRoleId).not.toHaveBeenCalled()
    })

    it('allows live Admin to view another shop product detail', async () => {
      const sellerProduct = {
        id: 102,
        name: 'Seller A Draft',
        publishedAt: null,
        createdById: SELLER_A_ID,
      }
      productRepo.findDetailById.mockResolvedValue(sellerProduct)
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })

      const result = await service.getDetail({
        productId: 102,
        actorUserId: ADMIN_USER_ID,
        languageId: 'en',
      })

      expect(result).toEqual(sellerProduct)
      expect(sharedUserRepository.findUnique).toHaveBeenCalledWith({ id: ADMIN_USER_ID })
      expect(sharedRoleRepository.getAdminRoleId).toHaveBeenCalledTimes(1)
    })

    it('rejects with 403 ForbiddenAccessException when Seller tries to view another shop product', async () => {
      const sellerAProduct = {
        id: 103,
        name: 'Seller A Product',
        publishedAt: null,
        createdById: SELLER_A_ID,
      }
      productRepo.findDetailById.mockResolvedValue(sellerAProduct)
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_B_ID, roleId: SELLER_ROLE_ID })

      await expect(service.getDetail({ productId: 103, actorUserId: SELLER_B_ID, languageId: 'vi' })).rejects.toBe(
        ForbiddenAccessException,
      )
    })

    it('rejects with 403 ForbiddenAccessException when non-owner actor is missing in live DB', async () => {
      const sellerAProduct = {
        id: 104,
        name: 'Seller A Product',
        publishedAt: null,
        createdById: SELLER_A_ID,
      }
      productRepo.findDetailById.mockResolvedValue(sellerAProduct)
      sharedUserRepository.findUnique.mockResolvedValue(null)

      await expect(service.getDetail({ productId: 104, actorUserId: SELLER_B_ID, languageId: 'vi' })).rejects.toBe(
        ForbiddenAccessException,
      )
    })
  })

  describe('create', () => {
    it('validates active brand and categories in parallel and creates product with SKUs', async () => {
      const createdDetail = { id: 201, name: createPayload.name, createdById: SELLER_A_ID }
      productRepo.findActiveBrandById.mockResolvedValue({ id: createPayload.brandId })
      productRepo.countActiveCategories.mockResolvedValue(createPayload.categories.length)
      productRepo.create.mockResolvedValue(createdDetail)

      const result = await service.create({
        data: createPayload,
        createdById: SELLER_A_ID,
        languageId: 'vi',
      })

      expect(productRepo.findActiveBrandById).toHaveBeenCalledWith(createPayload.brandId)
      expect(productRepo.countActiveCategories).toHaveBeenCalledWith(createPayload.categories)
      expect(productRepo.create).toHaveBeenCalledWith({
        createdById: SELLER_A_ID,
        data: createPayload,
        languageId: 'vi',
      })
      expect(result).toEqual(createdDetail)
    })

    it('throws 404 NotFoundRecordException when brand is missing or soft-deleted', async () => {
      productRepo.findActiveBrandById.mockResolvedValue(null)
      productRepo.countActiveCategories.mockResolvedValue(createPayload.categories.length)

      await expect(service.create({ data: createPayload, createdById: SELLER_A_ID, languageId: 'vi' })).rejects.toBe(
        NotFoundRecordException,
      )
      expect(productRepo.create).not.toHaveBeenCalled()
    })

    it('throws 404 NotFoundRecordException when any category is missing or soft-deleted', async () => {
      productRepo.findActiveBrandById.mockResolvedValue({ id: createPayload.brandId })
      productRepo.countActiveCategories.mockResolvedValue(1)

      await expect(service.create({ data: createPayload, createdById: SELLER_A_ID, languageId: 'vi' })).rejects.toBe(
        NotFoundRecordException,
      )
      expect(productRepo.create).not.toHaveBeenCalled()
    })

    it('maps Prisma P2002 unique constraint error to 422 SKUValueAlreadyExistsException', async () => {
      productRepo.findActiveBrandById.mockResolvedValue({ id: createPayload.brandId })
      productRepo.countActiveCategories.mockResolvedValue(createPayload.categories.length)
      productRepo.create.mockRejectedValue(createPrismaKnownError('P2002'))

      await expect(service.create({ data: createPayload, createdById: SELLER_A_ID, languageId: 'vi' })).rejects.toBe(
        SKUValueAlreadyExistsException,
      )
    })

    it('maps Prisma P2003 foreign key constraint error to 404 NotFoundRecordException', async () => {
      productRepo.findActiveBrandById.mockResolvedValue({ id: createPayload.brandId })
      productRepo.countActiveCategories.mockResolvedValue(createPayload.categories.length)
      productRepo.create.mockRejectedValue(createPrismaKnownError('P2003'))

      await expect(service.create({ data: createPayload, createdById: SELLER_A_ID, languageId: 'vi' })).rejects.toBe(
        NotFoundRecordException,
      )
    })

    it('rethrows unexpected database errors without swallowing them', async () => {
      const unexpectedError = new Error('Connection lost')
      productRepo.findActiveBrandById.mockResolvedValue({ id: createPayload.brandId })
      productRepo.countActiveCategories.mockResolvedValue(createPayload.categories.length)
      productRepo.create.mockRejectedValue(unexpectedError)

      await expect(service.create({ data: createPayload, createdById: SELLER_A_ID, languageId: 'vi' })).rejects.toBe(
        unexpectedError,
      )
    })
  })

  describe('ProductRepo (create & active FK lookups)', () => {
    it('findActiveBrandById filters deletedAt: null and selects only id', async () => {
      const findFirst = jest.fn().mockResolvedValue({ id: 5 })
      const findUnique = jest.fn().mockResolvedValue({ id: 5 })
      const prismaMock = {
        brand: { findFirst, findUnique },
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)
      const result = await repo.findActiveBrandById(5)

      expect(result).toEqual({ id: 5 })
      const activeCall = (findFirst.mock.calls[0] ?? findUnique.mock.calls[0]) as [Record<string, unknown>] | undefined
      expect(activeCall?.[0]).toEqual({
        where: { id: 5, deletedAt: null },
        select: { id: true },
      })
    })

    it('countActiveCategories filters id in categoryIds and deletedAt: null', async () => {
      const count = jest.fn().mockResolvedValue(2)
      const prismaMock = {
        category: { count },
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)
      const result = await repo.countActiveCategories([1, 2])

      expect(result).toBe(2)
      expect(count).toHaveBeenCalledWith({
        where: {
          id: { in: [1, 2] },
          deletedAt: null,
        },
      })
    })

    it('create builds atomic nested Product, categories.connect, skus.createMany, and detail include', async () => {
      const createdDetail = { id: 201 }
      const create = jest.fn().mockResolvedValue(createdDetail)
      const prismaMock = {
        product: { create },
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)
      const result = await repo.create({
        createdById: SELLER_A_ID,
        data: createPayload,
        languageId: 'vi',
      })

      expect(result).toEqual(createdDetail)
      expect(create).toHaveBeenCalledWith({
        data: {
          name: createPayload.name,
          publishedAt: createPayload.publishedAt,
          basePrice: createPayload.basePrice,
          virtualPrice: createPayload.virtualPrice,
          brandId: createPayload.brandId,
          images: createPayload.images,
          variants: createPayload.variants,
          createdById: SELLER_A_ID,
          updatedById: SELLER_A_ID,
          categories: {
            connect: [{ id: 1 }, { id: 2 }],
          },
          skus: {
            createMany: {
              data: [
                {
                  value: 'M',
                  price: 150000,
                  stock: 10,
                  image: 'https://cdn.example.com/polo-m.jpg',
                  createdById: SELLER_A_ID,
                  updatedById: SELLER_A_ID,
                },
                {
                  value: 'L',
                  price: 160000,
                  stock: 5,
                  image: 'https://cdn.example.com/polo-l.jpg',
                  createdById: SELLER_A_ID,
                  updatedById: SELLER_A_ID,
                },
              ],
            },
          },
        },
        include: {
          productTranslations: {
            where: { languageId: 'vi', deletedAt: null },
          },
          skus: {
            where: { deletedAt: null },
            orderBy: { id: 'asc' },
          },
          brand: {
            include: {
              brandTranslations: {
                where: { languageId: 'vi', deletedAt: null },
              },
            },
          },
          categories: {
            where: { deletedAt: null },
            include: {
              categoryTranslations: {
                where: { languageId: 'vi', deletedAt: null },
              },
            },
          },
          createdBy: {
            select: {
              id: true,
              name: true,
              avatar: true,
            },
          },
        },
      })
    })
  })
})
