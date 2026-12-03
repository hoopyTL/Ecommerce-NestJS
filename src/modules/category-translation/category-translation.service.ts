import { Injectable } from '@nestjs/common'
import { NotFoundRecordException } from 'src/shared/error'
import {
  isForeignKeyConstraintPrismaError,
  isNotFoundPrismaError,
  isUniqueConstraintPrismaError,
} from 'src/shared/helpers'
import { MessageResType } from 'src/shared/models/res.model'
import { CategoryTranslationAlreadyExistsException } from './category-translation.error'
import {
  CategoryTranslationType,
  CreateCategoryTranslationBodyType,
  UpdateCategoryTranslationBodyType,
} from './category-translation.model'
import { CategoryTranslationRepo } from './category-translation.repo'

@Injectable()
export class CategoryTranslationService {
  constructor(private readonly categoryTranslationRepo: CategoryTranslationRepo) {}

  async findById(id: number): Promise<CategoryTranslationType> {
    const categoryTranslation = await this.categoryTranslationRepo.findById(id)
    if (!categoryTranslation) {
      throw NotFoundRecordException
    }
    return categoryTranslation
  }

  private async ensureActiveCategoryAndLanguage(categoryId: number, languageId: string): Promise<void> {
    const [category, language] = await Promise.all([
      this.categoryTranslationRepo.findActiveCategoryById(categoryId),
      this.categoryTranslationRepo.findActiveLanguageById(languageId),
    ])

    if (!category || !language) {
      throw NotFoundRecordException
    }
  }

  async create(params: {
    data: CreateCategoryTranslationBodyType
    createdById: number
  }): Promise<CategoryTranslationType> {
    await this.ensureActiveCategoryAndLanguage(params.data.categoryId, params.data.languageId)
    try {
      return await this.categoryTranslationRepo.create(params)
    } catch (error) {
      if (isUniqueConstraintPrismaError(error)) {
        throw CategoryTranslationAlreadyExistsException
      }
      if (isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async update(params: {
    id: number
    data: UpdateCategoryTranslationBodyType
    updatedById: number
  }): Promise<CategoryTranslationType> {
    await this.ensureActiveCategoryAndLanguage(params.data.categoryId, params.data.languageId)
    try {
      return await this.categoryTranslationRepo.update(params)
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      if (isUniqueConstraintPrismaError(error)) {
        throw CategoryTranslationAlreadyExistsException
      }
      if (isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async delete(params: { id: number; deletedById: number }): Promise<MessageResType> {
    try {
      await this.categoryTranslationRepo.delete(params)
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
