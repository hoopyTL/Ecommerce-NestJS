import { Injectable } from '@nestjs/common'
import { NotFoundRecordException } from 'src/shared/error'
import {
  isForeignKeyConstraintPrismaError,
  isNotFoundPrismaError,
  isUniqueConstraintPrismaError,
} from 'src/shared/helpers'
import { MessageResType } from 'src/shared/models/res.model'
import { BrandTranslationAlreadyExistsException } from './brand-translation.error'
import {
  BrandTranslationType,
  CreateBrandTranslationBodyType,
  UpdateBrandTranslationBodyType,
} from './brand-translation.model'
import { BrandTranslationRepo } from './brand-translation.repo'

@Injectable()
export class BrandTranslationService {
  constructor(private readonly brandTranslationRepo: BrandTranslationRepo) {}

  async findById(id: number): Promise<BrandTranslationType> {
    const brandTranslation = await this.brandTranslationRepo.findById(id)
    if (!brandTranslation) {
      throw NotFoundRecordException
    }
    return brandTranslation
  }

  private async ensureActiveBrandAndLanguage(brandId: number, languageId: string): Promise<void> {
    const [brand, language] = await Promise.all([
      this.brandTranslationRepo.findActiveBrandById(brandId),
      this.brandTranslationRepo.findActiveLanguageById(languageId),
    ])

    if (!brand || !language) {
      throw NotFoundRecordException
    }
  }

  async create(params: { data: CreateBrandTranslationBodyType; createdById: number }): Promise<BrandTranslationType> {
    await this.ensureActiveBrandAndLanguage(params.data.brandId, params.data.languageId)
    try {
      return await this.brandTranslationRepo.create(params)
    } catch (error) {
      if (isUniqueConstraintPrismaError(error)) {
        throw BrandTranslationAlreadyExistsException
      }
      if (isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async update(params: {
    id: number
    data: UpdateBrandTranslationBodyType
    updatedById: number
  }): Promise<BrandTranslationType> {
    await this.ensureActiveBrandAndLanguage(params.data.brandId, params.data.languageId)
    try {
      return await this.brandTranslationRepo.update(params)
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      if (isUniqueConstraintPrismaError(error)) {
        throw BrandTranslationAlreadyExistsException
      }
      if (isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async delete(params: { id: number; deletedById: number }): Promise<MessageResType> {
    try {
      await this.brandTranslationRepo.delete(params)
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
