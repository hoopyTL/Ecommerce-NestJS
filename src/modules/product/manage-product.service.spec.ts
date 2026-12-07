import { Test, TestingModule } from '@nestjs/testing'
import { OrderBy, SortBy } from 'src/shared/constants/other.constant'
import { ForbiddenAccessException, NotFoundRecordException } from 'src/shared/error'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { ManageProductService } from './manage-product.service'
import { GetManageProductsQueryType } from './product.model'
import { ProductRepo } from './product.repo'

describe('ManageProductService (Read & Ownership)', () => {
  let service: ManageProductService
  let productRepo: {
    list: jest.Mock
    findDetailById: jest.Mock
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

  beforeEach(async () => {
    productRepo = {
      list: jest.fn(),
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
})
