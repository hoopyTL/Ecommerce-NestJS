import { Injectable } from '@nestjs/common'
import { NotFoundRecordException } from 'src/shared/error'
import { isForeignKeyConstraintPrismaError, isNotFoundPrismaError } from 'src/shared/helpers'
import { MessageResType } from 'src/shared/models/res.model'
import {
  CategoryCannotBeItsOwnParentException,
  CategoryHasChildrenCannotHaveParentException,
  MaxCategoryDepthExceededException,
} from './category.error'
import {
  CategoryIncludeTranslationType,
  CategoryType,
  CreateCategoryBodyType,
  GetAllCategoriesResType,
  UpdateCategoryBodyType,
} from './category.model'
import { CategoryRepo } from './category.repo'

@Injectable()
export class CategoryService {
  constructor(private readonly categoryRepo: CategoryRepo) {}

  findAll(params: { parentCategoryId?: number; languageId: string }): Promise<GetAllCategoriesResType> {
    return this.categoryRepo.findAll(params)
  }

  async findById(id: number, languageId: string): Promise<CategoryIncludeTranslationType> {
    const category = await this.categoryRepo.findById(id, languageId)
    if (!category) {
      throw NotFoundRecordException
    }
    return category
  }

  private async validateParentCategory(params: { id?: number; parentCategoryId?: number | null }): Promise<void> {
    const { id, parentCategoryId } = params
    if (parentCategoryId == null) {
      return
    }

    if (id !== undefined && parentCategoryId === id) {
      throw CategoryCannotBeItsOwnParentException
    }

    const [parent, activeChild] = await Promise.all([
      this.categoryRepo.findActiveById(parentCategoryId),
      id !== undefined ? this.categoryRepo.findFirstActiveChild(id) : Promise.resolve(null),
    ])

    if (!parent) {
      throw NotFoundRecordException
    }

    if (parent.parentCategoryId !== null) {
      throw MaxCategoryDepthExceededException
    }

    if (activeChild) {
      throw CategoryHasChildrenCannotHaveParentException
    }
  }

  async create(params: { data: CreateCategoryBodyType; createdById: number }): Promise<CategoryType> {
    await this.validateParentCategory({ parentCategoryId: params.data.parentCategoryId })
    try {
      return await this.categoryRepo.create(params)
    } catch (error) {
      if (isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async update(params: { id: number; data: UpdateCategoryBodyType; updatedById: number }): Promise<CategoryType> {
    await this.validateParentCategory({ id: params.id, parentCategoryId: params.data.parentCategoryId })
    try {
      return await this.categoryRepo.update(params)
    } catch (error) {
      if (isNotFoundPrismaError(error) || isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async delete(params: { id: number; deletedById: number }): Promise<MessageResType> {
    try {
      await this.categoryRepo.delete(params)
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
