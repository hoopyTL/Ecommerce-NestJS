import { Injectable } from '@nestjs/common'
import { PrismaService } from 'src/shared/services/prisma.service'
import {
  BrandTranslationType,
  CreateBrandTranslationBodyType,
  UpdateBrandTranslationBodyType,
} from './brand-translation.model'

@Injectable()
export class BrandTranslationRepo {
  constructor(private readonly prismaService: PrismaService) {}

  findById(id: number): Promise<BrandTranslationType | null> {
    return this.prismaService.brandTranslation.findUnique({
      where: {
        id,
        deletedAt: null,
      },
    })
  }

  findActiveBrandById(brandId: number): Promise<{ id: number } | null> {
    return this.prismaService.brand.findUnique({
      where: {
        id: brandId,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    })
  }

  findActiveLanguageById(languageId: string): Promise<{ id: string } | null> {
    return this.prismaService.language.findUnique({
      where: {
        id: languageId,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    })
  }

  create(params: { createdById: number | null; data: CreateBrandTranslationBodyType }): Promise<BrandTranslationType> {
    return this.prismaService.brandTranslation.create({
      data: {
        ...params.data,
        createdById: params.createdById,
        updatedById: params.createdById,
      },
    })
  }

  update(params: {
    id: number
    updatedById: number
    data: UpdateBrandTranslationBodyType
  }): Promise<BrandTranslationType> {
    return this.prismaService.brandTranslation.update({
      where: {
        id: params.id,
        deletedAt: null,
      },
      data: {
        ...params.data,
        updatedById: params.updatedById,
      },
    })
  }

  delete(params: { id: number; deletedById: number }, isHard?: boolean): Promise<BrandTranslationType> {
    return isHard
      ? this.prismaService.brandTranslation.delete({
          where: { id: params.id },
        })
      : this.prismaService.brandTranslation.update({
          where: {
            id: params.id,
            deletedAt: null,
          },
          data: {
            deletedAt: new Date(),
            deletedById: params.deletedById,
          },
        })
  }
}
