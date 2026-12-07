import { Injectable } from '@nestjs/common'
import { ForbiddenAccessException, NotFoundRecordException } from 'src/shared/error'
import {
  isForeignKeyConstraintPrismaError,
  isNotFoundPrismaError,
  isUniqueConstraintPrismaError,
} from 'src/shared/helpers'
import { MessageResType } from 'src/shared/models/res.model'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { ProductTranslationAlreadyExistsException } from './product-translation.error'
import {
  CreateProductTranslationBodyType,
  ProductTranslationType,
  UpdateProductTranslationBodyType,
} from './product-translation.model'
import { ProductTranslationRepo } from './product-translation.repo'

@Injectable()
export class ProductTranslationService {
  constructor(
    private readonly productTranslationRepo: ProductTranslationRepo,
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

  private async validateActiveProductAndLanguage(
    productId: number,
    languageId: string,
  ): Promise<{ id: number; createdById: number }> {
    const [product, language] = await Promise.all([
      this.productTranslationRepo.findActiveProductOwnerById(productId),
      this.productTranslationRepo.findActiveLanguageById(languageId),
    ])

    if (!product || !language) {
      throw NotFoundRecordException
    }

    return product
  }

  async findById(params: { id: number; actorUserId: number }): Promise<ProductTranslationType> {
    const existing = await this.productTranslationRepo.findByIdWithOwner(params.id)
    if (!existing) {
      throw NotFoundRecordException
    }
    const { product, ...translation } = existing
    await this.validateOwnership(product.createdById, params.actorUserId)
    return translation
  }

  async create(params: {
    data: CreateProductTranslationBodyType
    createdById: number
  }): Promise<ProductTranslationType> {
    const product = await this.validateActiveProductAndLanguage(params.data.productId, params.data.languageId)
    await this.validateOwnership(product.createdById, params.createdById)
    try {
      return await this.productTranslationRepo.create(params)
    } catch (error) {
      if (isUniqueConstraintPrismaError(error)) {
        throw ProductTranslationAlreadyExistsException
      }
      if (isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async update(params: {
    id: number
    data: UpdateProductTranslationBodyType
    updatedById: number
  }): Promise<ProductTranslationType> {
    const existing = await this.productTranslationRepo.findByIdWithOwner(params.id)
    if (!existing) {
      throw NotFoundRecordException
    }
    await this.validateOwnership(existing.product.createdById, params.updatedById)

    const targetProduct = await this.validateActiveProductAndLanguage(params.data.productId, params.data.languageId)
    if (targetProduct.createdById !== existing.product.createdById) {
      await this.validateOwnership(targetProduct.createdById, params.updatedById)
    }

    try {
      return await this.productTranslationRepo.update(params)
    } catch (error) {
      if (isUniqueConstraintPrismaError(error)) {
        throw ProductTranslationAlreadyExistsException
      }
      if (isNotFoundPrismaError(error) || isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async delete(params: { id: number; deletedById: number }): Promise<MessageResType> {
    const existing = await this.productTranslationRepo.findByIdWithOwner(params.id)
    if (!existing) {
      throw NotFoundRecordException
    }
    await this.validateOwnership(existing.product.createdById, params.deletedById)

    try {
      await this.productTranslationRepo.delete(params)
      return {
        message: 'Delete successfully',
      }
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }
}
