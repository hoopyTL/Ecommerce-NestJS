import { Injectable } from '@nestjs/common'
import { PaginationQueryType } from 'src/shared/models/request.model'
import { PrismaService } from 'src/shared/services/prisma.service'
import {
  BrandIncludeTranslationType,
  BrandType,
  CreateBrandBodyType,
  GetBrandsResType,
  UpdateBrandBodyType,
} from './brand.model'
import { ALL_LANGUAGE_CODE } from 'src/shared/constants/other.constant'

@Injectable()
export class BrandRepo {
  constructor(private readonly prismaService: PrismaService) {}

  async list(pagination: PaginationQueryType, languageId: string): Promise<GetBrandsResType> {
    const { page, limit } = pagination
    const where = { deletedAt: null }
    const [totalItems, data] = await Promise.all([
      this.prismaService.brand.count({ where }),
      this.prismaService.brand.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          brandTranslations: {
            where: languageId === ALL_LANGUAGE_CODE ? { deletedAt: null } : { languageId, deletedAt: null },
          },
        },
      }),
    ])

    return {
      data,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
      page,
      limit,
    }
  }

  findById(id: number, languageId: string): Promise<BrandIncludeTranslationType | null> {
    const where = { id, deletedAt: null }
    return this.prismaService.brand.findUnique({
      where,
      include: {
        brandTranslations: {
          where: languageId === ALL_LANGUAGE_CODE ? { deletedAt: null } : { languageId, deletedAt: null },
        },
      },
    })
  }

  create(params: { createdById: number | null; data: CreateBrandBodyType }): Promise<BrandType> {
    return this.prismaService.brand.create({
      data: {
        ...params.data,
        createdById: params.createdById,
        updatedById: params.createdById,
      },
    })
  }

  update(params: { id: number; updatedById: number; data: UpdateBrandBodyType }): Promise<BrandType> {
    return this.prismaService.brand.update({
      where: { id: params.id, deletedAt: null },
      data: {
        ...params.data,
        updatedById: params.updatedById,
      },
    })
  }

  delete(params: { id: number; deletedById: number }, isHard?: boolean): Promise<BrandType> {
    return isHard
      ? this.prismaService.brand.delete({ where: { id: params.id } })
      : this.prismaService.$transaction(async (tx) => {
          const deletedBrand = await tx.brand.update({
            where: { id: params.id, deletedAt: null },
            data: { deletedAt: new Date(), deletedById: params.deletedById },
          })

          await tx.brandTranslation.updateMany({
            where: {
              brandId: params.id,
              deletedAt: null,
            },
            data: {
              deletedAt: new Date(),
              deletedById: params.deletedById,
            },
          })
          return deletedBrand
        })
  }
}
