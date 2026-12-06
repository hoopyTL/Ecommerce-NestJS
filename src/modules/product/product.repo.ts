import { Injectable } from '@nestjs/common'
import { ALL_LANGUAGE_CODE, OrderBy, OrderByType, SortByType } from 'src/shared/constants/other.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { GetProductDetailResType, GetProductsResType } from './product.model'
import { Prisma } from '@prisma/client'

export interface ProductListParams {
  page: number
  limit: number
  name?: string
  brandIds?: number[]
  categories?: number[]
  minPrice?: number
  maxPrice?: number
  createdById?: number
  orderBy: OrderByType
  sortBy: SortByType
  isPublic?: boolean
  languageId: string
}

@Injectable()
export class ProductRepo {
  constructor(private readonly prismaService: PrismaService) {}

  private buildTranslationWhere(languageId: string) {
    return languageId === ALL_LANGUAGE_CODE ? { deletedAt: null } : { languageId, deletedAt: null }
  }

  async list(params: ProductListParams): Promise<GetProductsResType> {
    const {
      page,
      limit,
      name,
      brandIds,
      categories,
      minPrice,
      maxPrice,
      createdById,
      orderBy,
      sortBy,
      isPublic,
      languageId,
    } = params
    const where: Prisma.ProductWhereInput = {
      deletedAt: null,
    }
    const andFilters: Prisma.ProductWhereInput[] = []
    const now = new Date()

    if (isPublic === true) {
      where.publishedAt = { not: null, lte: now }
    } else if (isPublic === false) {
      andFilters.push({
        OR: [{ publishedAt: { not: null, gt: now } }, { publishedAt: null }],
      })
    }
    if (createdById !== undefined) {
      where.createdById = createdById
    }
    if (brandIds !== undefined && brandIds.length > 0) {
      where.brandId = { in: brandIds }
    }
    if (minPrice !== undefined || maxPrice !== undefined) {
      where.basePrice = {
        ...(minPrice !== undefined ? { gte: minPrice } : {}),
        ...(maxPrice !== undefined ? { lte: maxPrice } : {}),
      }
    }
    if (categories !== undefined && categories.length > 0) {
      where.categories = {
        some: { id: { in: categories }, deletedAt: null },
      }
    }

    if (name) {
      andFilters.push({
        OR: [
          { name: { contains: name, mode: 'insensitive' } },
          { productTranslations: { some: { deletedAt: null, name: { contains: name, mode: 'insensitive' } } } },
        ],
      })
    }

    if (andFilters.length > 0) {
      where.AND = andFilters
    }

    let primaryOrderBy: Prisma.ProductOrderByWithRelationInput
    if (orderBy === OrderBy.Price) {
      primaryOrderBy = { basePrice: sortBy }
    } else if (orderBy === OrderBy.Sale) {
      primaryOrderBy = { orders: { _count: sortBy } }
    } else {
      primaryOrderBy = { createdAt: sortBy }
    }

    const [totalItems, data] = await Promise.all([
      this.prismaService.product.count({
        where,
      }),
      this.prismaService.product.findMany({
        where,
        include: {
          productTranslations: {
            where: this.buildTranslationWhere(languageId),
          },
        },
        orderBy: [primaryOrderBy, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ])

    return {
      data,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
      page: page,
      limit: limit,
    }
  }

  findDetailById(params: {
    id: number
    languageId: string
    isPublicOnly: boolean
  }): Promise<GetProductDetailResType | null> {
    const { id, languageId, isPublicOnly } = params
    return this.prismaService.product.findFirst({
      where: { id, deletedAt: null, ...(isPublicOnly ? { publishedAt: { not: null, lte: new Date() } } : {}) },
      include: {
        productTranslations: {
          where: this.buildTranslationWhere(languageId),
        },
        skus: {
          where: { deletedAt: null },
          orderBy: { id: 'asc' },
        },
        brand: {
          include: {
            brandTranslations: {
              where: this.buildTranslationWhere(languageId),
            },
          },
        },
        categories: {
          where: { deletedAt: null },
          include: {
            categoryTranslations: {
              where: this.buildTranslationWhere(languageId),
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
  }
}
