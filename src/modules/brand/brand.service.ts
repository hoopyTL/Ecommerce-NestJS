import { Injectable } from '@nestjs/common'
import { NotFoundRecordException } from 'src/shared/error'
import { isNotFoundPrismaError } from 'src/shared/helpers'
import { PaginationQueryType } from 'src/shared/models/request.model'
import { MessageResType } from 'src/shared/models/res.model'
import {
  BrandIncludeTranslationType,
  BrandType,
  CreateBrandBodyType,
  GetBrandsResType,
  UpdateBrandBodyType,
} from './brand.model'
import { BrandRepo } from './brand.repo'

@Injectable()
export class BrandService {
  constructor(private readonly brandRepo: BrandRepo) {}

  list(pagination: PaginationQueryType, languageId: string): Promise<GetBrandsResType> {
    return this.brandRepo.list(pagination, languageId)
  }

  async findById(id: number, languageId: string): Promise<BrandIncludeTranslationType> {
    const brand = await this.brandRepo.findById(id, languageId)
    if (!brand) {
      throw NotFoundRecordException
    }
    return brand
  }

  create(params: { data: CreateBrandBodyType; createdById: number }): Promise<BrandType> {
    return this.brandRepo.create(params)
  }

  async update(params: { id: number; data: UpdateBrandBodyType; updatedById: number }): Promise<BrandType> {
    try {
      return await this.brandRepo.update(params)
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async delete(params: { id: number; deletedById: number }): Promise<MessageResType> {
    try {
      await this.brandRepo.delete(params)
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
