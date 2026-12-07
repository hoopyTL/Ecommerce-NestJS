import {
  isForeignKeyConstraintPrismaError,
  isNotFoundPrismaError,
  isUniqueConstraintPrismaError,
} from 'src/shared/helpers'
import { Injectable } from '@nestjs/common'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import {
  CreateProductBodyType,
  GetManageProductsQueryType,
  GetProductDetailResType,
  GetProductsResType,
  UpdateProductBodyType,
} from './product.model'
import { ProductRepo } from './product.repo'
import { ForbiddenAccessException, NotFoundRecordException } from 'src/shared/error'
import { MessageResType } from 'src/shared/models/res.model'
import { SKUValueAlreadyExistsException } from './product.error'

@Injectable()
export class ManageProductService {
  constructor(
    private readonly productRepo: ProductRepo,
    private readonly sharedUserRepository: SharedUserRepository,
    private readonly sharedRoleRepository: SharedRoleRepository,
  ) {}

  private async isAdmin(actorUserId: number): Promise<boolean> {
    const [user, adminRoleId] = await Promise.all([
      this.sharedUserRepository.findUnique({ id: actorUserId }),
      this.sharedRoleRepository.getAdminRoleId(),
    ])
    if (!user) {
      throw ForbiddenAccessException
    }
    return user.roleId === adminRoleId
  }

  private async validateOwnership(ownerId: number, actorUserId: number): Promise<void> {
    if (ownerId === actorUserId) {
      return
    }
    if (!(await this.isAdmin(actorUserId))) {
      throw ForbiddenAccessException
    }
  }

  async list(params: {
    query: GetManageProductsQueryType
    actorUserId: number
    languageId: string
  }): Promise<GetProductsResType> {
    const { query, actorUserId, languageId } = params
    const isAdmin = await this.isAdmin(actorUserId)

    if (!isAdmin && query.createdById !== undefined && query.createdById !== actorUserId) {
      throw ForbiddenAccessException
    }

    const createdById = isAdmin ? query.createdById : actorUserId
    return this.productRepo.list({ ...query, createdById, languageId })
  }

  async getDetail(params: {
    productId: number
    actorUserId: number
    languageId: string
  }): Promise<GetProductDetailResType> {
    const product = await this.productRepo.findDetailById({
      id: params.productId,
      languageId: params.languageId,
      isPublicOnly: false,
    })
    if (!product) {
      throw NotFoundRecordException
    }
    await this.validateOwnership(product.createdById, params.actorUserId)
    return product
  }

  private async validateBrandAndCategories(brandId: number, categoryIds: number[]): Promise<void> {
    const [brand, activeCategoriesCount] = await Promise.all([
      this.productRepo.findActiveBrandById(brandId),
      this.productRepo.countActiveCategories(categoryIds),
    ])

    if (!brand || activeCategoriesCount !== categoryIds.length) {
      throw NotFoundRecordException
    }
  }

  async create(params: {
    data: CreateProductBodyType
    createdById: number
    languageId: string
  }): Promise<GetProductDetailResType> {
    const { data, createdById, languageId } = params
    await this.validateBrandAndCategories(data.brandId, data.categories)
    try {
      return await this.productRepo.create({ createdById, data, languageId })
    } catch (error) {
      if (isUniqueConstraintPrismaError(error)) {
        throw SKUValueAlreadyExistsException
      }
      if (isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async update(params: {
    id: number
    data: UpdateProductBodyType
    updatedById: number
    languageId: string
  }): Promise<GetProductDetailResType> {
    const existingProduct = await this.productRepo.findActiveOwnerById(params.id)
    if (!existingProduct) {
      throw NotFoundRecordException
    }
    await this.validateOwnership(existingProduct.createdById, params.updatedById)
    await this.validateBrandAndCategories(params.data.brandId, params.data.categories)
    try {
      const product = await this.productRepo.update(params)
      if (!product) throw NotFoundRecordException
      return product
    } catch (error) {
      if (isUniqueConstraintPrismaError(error)) {
        throw SKUValueAlreadyExistsException
      }
      if (isNotFoundPrismaError(error) || isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async delete(params: { id: number; deletedById: number }): Promise<MessageResType> {
    const existingProduct = await this.productRepo.findActiveOwnerById(params.id)
    if (!existingProduct) throw NotFoundRecordException

    await this.validateOwnership(existingProduct.createdById, params.deletedById)
    try {
      await this.productRepo.delete(params)
      return { message: 'Delete successfully' }
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }
}
