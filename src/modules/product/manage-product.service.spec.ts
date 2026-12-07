import { Test, TestingModule } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { OrderBy, SortBy } from 'src/shared/constants/other.constant'
import { ForbiddenAccessException, NotFoundRecordException } from 'src/shared/error'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { PrismaService } from 'src/shared/services/prisma.service'
import { ManageProductService } from './manage-product.service'
import { SKUValueAlreadyExistsException } from './product.error'
import { CreateProductBodyType, GetManageProductsQueryType, UpdateProductBodyType } from './product.model'
import { ProductRepo } from './product.repo'

const extractRawSqlText = (arg: unknown): string => {
  if (Array.isArray(arg)) {
    return arg.join(' ')
  }
  if (arg && typeof arg === 'object' && 'strings' in arg && Array.isArray(arg.strings)) {
    return arg.strings.join(' ')
  }
  return String(arg)
}

describe('ManageProductService', () => {
  let service: ManageProductService
  let productRepo: {
    list: jest.Mock
    findDetailById: jest.Mock
    findActiveBrandById: jest.Mock
    countActiveCategories: jest.Mock
    create: jest.Mock
    findActiveOwnerById: jest.Mock
    update: jest.Mock
    delete: jest.Mock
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
      findActiveOwnerById: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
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

  describe('update', () => {
    const updatePayload: UpdateProductBodyType = {
      ...createPayload,
      name: 'Classic Polo v2',
      publishedAt: undefined,
    }

    it('updates product when owner updates their own product with 0 live DB admin queries', async () => {
      const updatedDetail = { id: 101, name: updatePayload.name, createdById: SELLER_A_ID }
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      productRepo.findActiveBrandById.mockResolvedValue({ id: updatePayload.brandId })
      productRepo.countActiveCategories.mockResolvedValue(updatePayload.categories.length)
      productRepo.update.mockResolvedValue(updatedDetail)

      const result = await service.update({
        id: 101,
        data: updatePayload,
        updatedById: SELLER_A_ID,
        languageId: 'vi',
      })

      expect(result).toEqual(updatedDetail)
      expect(sharedUserRepository.findUnique).not.toHaveBeenCalled()
      expect(sharedRoleRepository.getAdminRoleId).not.toHaveBeenCalled()
      expect(productRepo.update).toHaveBeenCalledWith({
        id: 101,
        updatedById: SELLER_A_ID,
        data: updatePayload,
        languageId: 'vi',
      })
    })

    it('allows live Admin to update another shop product', async () => {
      const updatedDetail = { id: 101, name: updatePayload.name, createdById: SELLER_A_ID }
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
      productRepo.findActiveBrandById.mockResolvedValue({ id: updatePayload.brandId })
      productRepo.countActiveCategories.mockResolvedValue(updatePayload.categories.length)
      productRepo.update.mockResolvedValue(updatedDetail)

      const result = await service.update({
        id: 101,
        data: updatePayload,
        updatedById: ADMIN_USER_ID,
        languageId: 'en',
      })

      expect(result).toEqual(updatedDetail)
      expect(sharedUserRepository.findUnique).toHaveBeenCalledWith({ id: ADMIN_USER_ID })
      expect(productRepo.update).toHaveBeenCalledWith({
        id: 101,
        updatedById: ADMIN_USER_ID,
        data: updatePayload,
        languageId: 'en',
      })
    })

    it('throws 404 NotFoundRecordException when product is missing or soft-deleted before ownership check', async () => {
      productRepo.findActiveOwnerById.mockResolvedValue(null)

      await expect(
        service.update({ id: 999, data: updatePayload, updatedById: SELLER_A_ID, languageId: 'vi' }),
      ).rejects.toBe(NotFoundRecordException)

      expect(sharedUserRepository.findUnique).not.toHaveBeenCalled()
      expect(productRepo.findActiveBrandById).not.toHaveBeenCalled()
      expect(productRepo.update).not.toHaveBeenCalled()
    })

    it('throws 403 ForbiddenAccessException when Seller tries to update another shop product', async () => {
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_B_ID, roleId: SELLER_ROLE_ID })

      await expect(
        service.update({ id: 101, data: updatePayload, updatedById: SELLER_B_ID, languageId: 'vi' }),
      ).rejects.toBe(ForbiddenAccessException)

      expect(productRepo.findActiveBrandById).not.toHaveBeenCalled()
      expect(productRepo.update).not.toHaveBeenCalled()
    })

    it('throws 404 NotFoundRecordException when brand or category is missing or soft-deleted', async () => {
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      productRepo.findActiveBrandById.mockResolvedValue(null)
      productRepo.countActiveCategories.mockResolvedValue(updatePayload.categories.length)

      await expect(
        service.update({ id: 101, data: updatePayload, updatedById: SELLER_A_ID, languageId: 'vi' }),
      ).rejects.toBe(NotFoundRecordException)

      expect(productRepo.update).not.toHaveBeenCalled()
    })

    it('throws 404 NotFoundRecordException when ProductRepo.update returns null after concurrent delete', async () => {
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      productRepo.findActiveBrandById.mockResolvedValue({ id: updatePayload.brandId })
      productRepo.countActiveCategories.mockResolvedValue(updatePayload.categories.length)
      productRepo.update.mockResolvedValue(null)

      await expect(
        service.update({ id: 101, data: updatePayload, updatedById: SELLER_A_ID, languageId: 'vi' }),
      ).rejects.toBe(NotFoundRecordException)
    })

    it('maps Prisma P2002 to 422 SKUValueAlreadyExistsException', async () => {
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      productRepo.findActiveBrandById.mockResolvedValue({ id: updatePayload.brandId })
      productRepo.countActiveCategories.mockResolvedValue(updatePayload.categories.length)
      productRepo.update.mockRejectedValue(createPrismaKnownError('P2002'))

      await expect(
        service.update({ id: 101, data: updatePayload, updatedById: SELLER_A_ID, languageId: 'vi' }),
      ).rejects.toBe(SKUValueAlreadyExistsException)
    })

    it('maps Prisma P2025 and P2003 to 404 NotFoundRecordException', async () => {
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      productRepo.findActiveBrandById.mockResolvedValue({ id: updatePayload.brandId })
      productRepo.countActiveCategories.mockResolvedValue(updatePayload.categories.length)
      productRepo.update
        .mockRejectedValueOnce(createPrismaKnownError('P2025'))
        .mockRejectedValueOnce(createPrismaKnownError('P2003'))

      await expect(
        service.update({ id: 101, data: updatePayload, updatedById: SELLER_A_ID, languageId: 'vi' }),
      ).rejects.toBe(NotFoundRecordException)

      await expect(
        service.update({ id: 101, data: updatePayload, updatedById: SELLER_A_ID, languageId: 'vi' }),
      ).rejects.toBe(NotFoundRecordException)
    })
  })

  describe('delete', () => {
    it('throws 404 NotFoundRecordException when product does not exist or is already soft-deleted', async () => {
      productRepo.findActiveOwnerById.mockResolvedValue(null)

      await expect(service.delete({ id: 999, deletedById: SELLER_A_ID })).rejects.toBe(NotFoundRecordException)
      expect(sharedUserRepository.findUnique).not.toHaveBeenCalled()
      expect(productRepo.delete).not.toHaveBeenCalled()
    })

    it('allows owner Seller to soft-delete own product without querying isAdmin', async () => {
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      productRepo.delete.mockResolvedValue({ id: 101 })

      const result = await service.delete({ id: 101, deletedById: SELLER_A_ID })

      expect(result).toEqual({ message: 'Delete successfully' })
      expect(sharedUserRepository.findUnique).not.toHaveBeenCalled()
      expect(productRepo.delete).toHaveBeenCalledWith({ id: 101, deletedById: SELLER_A_ID })
    })

    it('allows live Admin to soft-delete another shop product', async () => {
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_B_ID })
      sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
      productRepo.delete.mockResolvedValue({ id: 101 })

      const result = await service.delete({ id: 101, deletedById: ADMIN_USER_ID })

      expect(result).toEqual({ message: 'Delete successfully' })
      expect(sharedUserRepository.findUnique).toHaveBeenCalledWith({ id: ADMIN_USER_ID })
      expect(productRepo.delete).toHaveBeenCalledWith({ id: 101, deletedById: ADMIN_USER_ID })
    })

    it('throws 403 ForbiddenAccessException when non-Admin Seller deletes another shop product', async () => {
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_B_ID })
      sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })

      await expect(service.delete({ id: 101, deletedById: SELLER_A_ID })).rejects.toBe(ForbiddenAccessException)
      expect(productRepo.delete).not.toHaveBeenCalled()
    })

    it('maps Prisma P2025 race condition during delete to 404 NotFoundRecordException', async () => {
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      productRepo.delete.mockRejectedValue(createPrismaKnownError('P2025'))

      await expect(service.delete({ id: 101, deletedById: SELLER_A_ID })).rejects.toBe(NotFoundRecordException)
    })

    it('rethrows unexpected errors from productRepo.delete', async () => {
      const unexpectedError = new Error('Connection lost')
      productRepo.findActiveOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      productRepo.delete.mockRejectedValue(unexpectedError)

      await expect(service.delete({ id: 101, deletedById: SELLER_A_ID })).rejects.toBe(unexpectedError)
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

  describe('ProductRepo (update, FOR UPDATE & 3-way SKU sync)', () => {
    it('findActiveOwnerById filters deletedAt: null and selects only id and createdById', async () => {
      const findFirst = jest.fn().mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      const findUnique = jest.fn().mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      const prismaMock = {
        product: { findFirst, findUnique },
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)
      const result = await repo.findActiveOwnerById(101)

      expect(result).toEqual({ id: 101, createdById: SELLER_A_ID })
      const activeCall = (findFirst.mock.calls[0] ?? findUnique.mock.calls[0]) as [Record<string, unknown>] | undefined
      expect(activeCall?.[0]).toEqual({
        where: { id: 101, deletedAt: null },
        select: { id: true, createdById: true },
      })
    })

    it('update locks active Product row with FOR UPDATE and returns null when 0 rows locked', async () => {
      const tx = {
        $queryRaw: jest.fn().mockResolvedValue([]),
        sKU: {
          findMany: jest.fn(),
          updateMany: jest.fn(),
          update: jest.fn(),
          createMany: jest.fn(),
        },
        product: {
          update: jest.fn(),
        },
      }
      const prismaMock = {
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => Promise.resolve(cb(tx))),
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)
      const result = await repo.update({
        id: 101,
        updatedById: SELLER_A_ID,
        data: createPayload,
        languageId: 'vi',
      })

      expect(result).toBeNull()
      expect(tx.$queryRaw).toHaveBeenCalledTimes(1)
      const sqlText = extractRawSqlText((tx.$queryRaw.mock.calls[0] as unknown[])[0]).toUpperCase()
      expect(sqlText).toContain('FOR UPDATE')
      expect(sqlText).toContain('DELETEDAT')
      expect(tx.sKU.findMany).not.toHaveBeenCalled()
      expect(tx.product.update).not.toHaveBeenCalled()
    })

    it('update executes 3-way SKU sync in order (delete -> update id ASC -> create with lockedProduct.createdById) and updates product categories', async () => {
      const callOrder: string[] = []
      const updatedDetail = { id: 101, name: 'Updated Polo' }

      const tx = {
        $queryRaw: jest.fn().mockImplementation(() => {
          callOrder.push('lock')
          return Promise.resolve([{ id: 101, createdById: SELLER_A_ID }])
        }),
        sKU: {
          findMany: jest.fn().mockImplementation(() => {
            callOrder.push('loadSKUs')
            return Promise.resolve([
              { id: 10, value: 'S', price: 100000, stock: 5, image: 's.jpg' },
              { id: 20, value: 'M', price: 150000, stock: 10, image: 'm.jpg' },
              { id: 30, value: 'L', price: 160000, stock: 8, image: 'l.jpg' },
            ])
          }),
          updateMany: jest.fn().mockImplementation(() => {
            callOrder.push('deleteSKUs')
            return Promise.resolve({ count: 1 })
          }),
          update: jest.fn().mockImplementation((args: { where: { id: number } }) => {
            callOrder.push(`updateSKU:${args.where.id}`)
            return Promise.resolve({ id: args.where.id })
          }),
          createMany: jest.fn().mockImplementation(() => {
            callOrder.push('createSKUs')
            return Promise.resolve({ count: 1 })
          }),
        },
        product: {
          update: jest.fn().mockImplementation(() => {
            callOrder.push('updateProduct')
            return Promise.resolve(updatedDetail)
          }),
        },
      }
      const prismaMock = {
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => Promise.resolve(cb(tx))),
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)
      const incomingData: UpdateProductBodyType = {
        name: 'Updated Polo',
        publishedAt: new Date('2026-12-07T00:00:00.000Z'),
        basePrice: 155000,
        virtualPrice: 210000,
        brandId: 5,
        images: ['https://cdn.example.com/polo-v2.jpg'],
        categories: [2, 3],
        variants: [{ value: 'Size', options: ['L', 'M', 'XL'] }],
        skus: [
          { value: 'L', price: 170000, stock: 12, image: 'l-new.jpg' },
          { value: 'M', price: 155000, stock: 9, image: 'm-new.jpg' },
          { value: 'XL', price: 180000, stock: 4, image: 'xl.jpg' },
        ],
      }

      const result = await repo.update({
        id: 101,
        updatedById: ADMIN_USER_ID,
        data: incomingData,
        languageId: 'vi',
      })

      expect(result).toEqual(updatedDetail)
      expect(callOrder).toEqual([
        'lock',
        'loadSKUs',
        'deleteSKUs',
        'updateSKU:20',
        'updateSKU:30',
        'createSKUs',
        'updateProduct',
      ])
      const deleteArgs = (
        tx.sKU.updateMany.mock.calls[0] as [
          {
            where: { id: { in: number[] }; deletedAt: null }
            data: { deletedAt: Date; deletedById: number }
          },
        ]
      )[0]
      expect(deleteArgs.where).toEqual({ id: { in: [10] }, deletedAt: null })
      expect(deleteArgs.data.deletedAt).toBeInstanceOf(Date)
      expect(deleteArgs.data.deletedById).toBe(ADMIN_USER_ID)
      expect(tx.sKU.update).toHaveBeenNthCalledWith(1, {
        where: { id: 20 },
        data: { price: 155000, stock: 9, image: 'm-new.jpg', updatedById: ADMIN_USER_ID },
      })
      expect(tx.sKU.update).toHaveBeenNthCalledWith(2, {
        where: { id: 30 },
        data: { price: 170000, stock: 12, image: 'l-new.jpg', updatedById: ADMIN_USER_ID },
      })
      // Admin editing Seller A's product must preserve Seller A as SKU.createdById
      expect(tx.sKU.createMany).toHaveBeenCalledWith({
        data: [
          {
            value: 'XL',
            price: 180000,
            stock: 4,
            image: 'xl.jpg',
            productId: 101,
            createdById: SELLER_A_ID,
            updatedById: ADMIN_USER_ID,
          },
        ],
      })

      const productUpdateArgs = (
        tx.product.update.mock.calls[0] as [
          {
            where: { id: number; deletedAt: null }
            data: Record<string, unknown>
            include: Record<string, unknown>
          },
        ]
      )[0]
      expect(productUpdateArgs.where).toEqual({ id: 101, deletedAt: null })
      expect(productUpdateArgs.data.createdById).toBeUndefined()
      expect(productUpdateArgs.data.updatedById).toBe(ADMIN_USER_ID)
      expect(productUpdateArgs.data.categories).toEqual({ set: [{ id: 2 }, { id: 3 }] })
      expect(productUpdateArgs.data.publishedAt).toEqual(incomingData.publishedAt)
    })

    it('update preserves publishedAt when undefined and explicitly sets null when publishedAt is null', async () => {
      const makeTx = () => ({
        $queryRaw: jest.fn().mockResolvedValue([{ id: 101, createdById: SELLER_A_ID }]),
        sKU: {
          findMany: jest.fn().mockResolvedValue([{ id: 20, value: 'M', price: 150000, stock: 10, image: 'm.jpg' }]),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          update: jest.fn().mockResolvedValue({ id: 20 }),
          createMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
        product: {
          update: jest.fn().mockResolvedValue({ id: 101 }),
        },
      })

      const baseUpdate: UpdateProductBodyType = {
        ...createPayload,
        variants: [{ value: 'Size', options: ['M'] }],
        skus: [{ value: 'M', price: 150000, stock: 10, image: 'm.jpg' }],
      }

      const txOmit = makeTx()
      const repoOmit = new ProductRepo({
        $transaction: jest.fn((cb: (client: typeof txOmit) => unknown) => Promise.resolve(cb(txOmit))),
      } as unknown as PrismaService)
      await repoOmit.update({
        id: 101,
        updatedById: SELLER_A_ID,
        data: { ...baseUpdate, publishedAt: undefined },
        languageId: 'vi',
      })
      const omitData = (txOmit.product.update.mock.calls[0] as [{ data: Record<string, unknown> }])[0].data
      expect(omitData.publishedAt).toBeUndefined()
      expect(txOmit.sKU.updateMany).not.toHaveBeenCalled()

      const txNull = makeTx()
      const repoNull = new ProductRepo({
        $transaction: jest.fn((cb: (client: typeof txNull) => unknown) => Promise.resolve(cb(txNull))),
      } as unknown as PrismaService)
      await repoNull.update({
        id: 101,
        updatedById: SELLER_A_ID,
        data: { ...baseUpdate, publishedAt: null },
        languageId: 'vi',
      })
      const nullData = (txNull.product.update.mock.calls[0] as [{ data: Record<string, unknown> }])[0].data
      expect(nullData.publishedAt).toBeNull()
      expect(txNull.sKU.updateMany).not.toHaveBeenCalled()
    })

    it('propagates mid-transaction failure so Prisma rolls back the entire update transaction', async () => {
      const txError = new Error('DB write failed mid-transaction')
      const tx = {
        $queryRaw: jest.fn().mockResolvedValue([{ id: 101, createdById: SELLER_A_ID }]),
        sKU: {
          findMany: jest.fn().mockResolvedValue([]),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
          update: jest.fn(),
          createMany: jest.fn().mockRejectedValue(txError),
        },
        product: {
          update: jest.fn(),
        },
      }
      const prismaMock = {
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => Promise.resolve(cb(tx))),
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)

      await expect(
        repo.update({
          id: 101,
          updatedById: SELLER_A_ID,
          data: createPayload,
          languageId: 'vi',
        }),
      ).rejects.toBe(txError)
      expect(tx.product.update).not.toHaveBeenCalled()
    })
  })

  describe('ProductRepo (cascade soft-delete)', () => {
    it('executes 3-step cascade soft-delete inside $transaction in order (Product -> SKU -> ProductTranslation) with a shared timestamp', async () => {
      const callOrder: string[] = []
      const deletedProduct = { id: 101, deletedById: SELLER_A_ID }

      const tx = {
        product: {
          update: jest.fn().mockImplementation(() => {
            callOrder.push('deleteProduct')
            return Promise.resolve(deletedProduct)
          }),
        },
        sKU: {
          updateMany: jest.fn().mockImplementation(() => {
            callOrder.push('deleteSKUs')
            return Promise.resolve({ count: 2 })
          }),
        },
        productTranslation: {
          updateMany: jest.fn().mockImplementation(() => {
            callOrder.push('deleteTranslations')
            return Promise.resolve({ count: 2 })
          }),
        },
      }
      const prismaMock = {
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => Promise.resolve(cb(tx))),
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)
      const result = await repo.delete({ id: 101, deletedById: SELLER_A_ID })

      expect(result).toEqual(deletedProduct)
      expect(callOrder).toEqual(['deleteProduct', 'deleteSKUs', 'deleteTranslations'])

      const productArgs = (
        tx.product.update.mock.calls[0] as [
          { where: { id: number; deletedAt: null }; data: { deletedAt: Date; deletedById: number } },
        ]
      )[0]
      const skuArgs = (
        tx.sKU.updateMany.mock.calls[0] as [
          { where: { productId: number; deletedAt: null }; data: { deletedAt: Date; deletedById: number } },
        ]
      )[0]
      const translationArgs = (
        tx.productTranslation.updateMany.mock.calls[0] as [
          { where: { productId: number; deletedAt: null }; data: { deletedAt: Date; deletedById: number } },
        ]
      )[0]

      expect(productArgs.where).toEqual({ id: 101, deletedAt: null })
      expect(productArgs.data.deletedAt).toBeInstanceOf(Date)
      expect(productArgs.data.deletedById).toBe(SELLER_A_ID)

      expect(skuArgs.where).toEqual({ productId: 101, deletedAt: null })
      expect(skuArgs.data.deletedAt).toBe(productArgs.data.deletedAt)
      expect(skuArgs.data.deletedById).toBe(SELLER_A_ID)

      expect(translationArgs.where).toEqual({ productId: 101, deletedAt: null })
      expect(translationArgs.data.deletedAt).toBe(productArgs.data.deletedAt)
      expect(translationArgs.data.deletedById).toBe(SELLER_A_ID)
    })

    it('performs hard delete directly on product when isHard is true', async () => {
      const deletedProduct = { id: 101 }
      const hardDelete = jest.fn().mockResolvedValue(deletedProduct)
      const transaction = jest.fn()
      const prismaMock = {
        product: { delete: hardDelete },
        $transaction: transaction,
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)
      const result = await repo.delete({ id: 101, deletedById: SELLER_A_ID }, true)

      expect(result).toEqual(deletedProduct)
      expect(transaction).not.toHaveBeenCalled()
      expect(hardDelete).toHaveBeenCalledWith({ where: { id: 101 } })
    })

    it('propagates mid-transaction failure so Prisma rolls back the entire cascade delete transaction', async () => {
      const txError = new Error('SKU cascade update failed')
      const tx = {
        product: {
          update: jest.fn().mockResolvedValue({ id: 101 }),
        },
        sKU: {
          updateMany: jest.fn().mockRejectedValue(txError),
        },
        productTranslation: {
          updateMany: jest.fn(),
        },
      }
      const prismaMock = {
        $transaction: jest.fn((cb: (client: typeof tx) => unknown) => Promise.resolve(cb(tx))),
      } as unknown as PrismaService

      const repo = new ProductRepo(prismaMock)

      await expect(repo.delete({ id: 101, deletedById: SELLER_A_ID })).rejects.toBe(txError)
      expect(tx.productTranslation.updateMany).not.toHaveBeenCalled()
    })
  })
})
