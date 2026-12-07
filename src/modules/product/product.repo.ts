import { Injectable } from '@nestjs/common'
import { ALL_LANGUAGE_CODE, OrderBy, OrderByType, SortByType } from 'src/shared/constants/other.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import {
  CreateProductBodyType,
  GetProductDetailResType,
  GetProductsResType,
  ProductType,
  UpdateProductBodyType,
  UpsertSKUBodyType,
} from './product.model'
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

  private buildDetailInclude(languageId: string) {
    const translationWhere = this.buildTranslationWhere(languageId)
    return {
      productTranslations: {
        where: translationWhere,
      },
      skus: {
        where: { deletedAt: null },
        orderBy: { id: 'asc' },
      },
      brand: {
        include: {
          brandTranslations: {
            where: translationWhere,
          },
        },
      },
      categories: {
        where: { deletedAt: null },
        include: {
          categoryTranslations: {
            where: translationWhere,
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
    } satisfies Prisma.ProductInclude
  }

  findDetailById(params: {
    id: number
    languageId: string
    isPublicOnly: boolean
  }): Promise<GetProductDetailResType | null> {
    const { id, languageId, isPublicOnly } = params
    return this.prismaService.product.findFirst({
      where: { id, deletedAt: null, ...(isPublicOnly ? { publishedAt: { not: null, lte: new Date() } } : {}) },
      include: this.buildDetailInclude(languageId),
    })
  }

  findActiveBrandById(brandId: number): Promise<{ id: number } | null> {
    return this.prismaService.brand.findFirst({
      where: { id: brandId, deletedAt: null },
      select: { id: true },
    })
  }

  countActiveCategories(categoryIds: number[]): Promise<number> {
    return this.prismaService.category.count({
      where: { id: { in: categoryIds }, deletedAt: null },
    })
  }

  create(params: {
    createdById: number
    data: CreateProductBodyType
    languageId: string
  }): Promise<GetProductDetailResType> {
    const { categories, skus, ...productData } = params.data
    return this.prismaService.product.create({
      data: {
        ...productData,
        createdById: params.createdById,
        updatedById: params.createdById,
        categories: { connect: categories.map((id) => ({ id })) },
        skus: {
          createMany: {
            data: skus.map((sku) => ({ ...sku, createdById: params.createdById, updatedById: params.createdById })),
          },
        },
      },
      include: this.buildDetailInclude(params.languageId),
    })
  }

  findActiveOwnerById(id: number): Promise<{ id: number; createdById: number } | null> {
    return this.prismaService.product.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, createdById: true },
    })
  }

  update(params: {
    id: number
    updatedById: number
    data: UpdateProductBodyType
    languageId: string
  }): Promise<GetProductDetailResType | null> {
    return this.prismaService.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<
        Array<{ id: number; createdById: number }>
      >`SELECT id, "createdById" FROM "Product" WHERE id = ${params.id} AND "deletedAt" IS NULL FOR UPDATE`

      if (lockedRows.length === 0) {
        return null
      }

      const lockedProduct = lockedRows[0]
      const existingSkus = await tx.sKU.findMany({
        where: {
          productId: params.id,
          deletedAt: null,
        },
        orderBy: { id: 'asc' },
      })

      const existingByValue = new Map(existingSkus.map((sku) => [sku.value, sku]))
      const incomingByValue = new Set(params.data.skus.map((sku) => sku.value))

      const skuIdsToDelete: number[] = []
      for (const sku of existingSkus) {
        if (!incomingByValue.has(sku.value)) {
          skuIdsToDelete.push(sku.id)
        }
      }

      const skusToUpdate: Array<{ id: number; price: number; stock: number; image: string }> = []
      const skusToCreate: Array<UpsertSKUBodyType> = []

      for (const sku of params.data.skus) {
        const existing = existingByValue.get(sku.value)
        if (existing) {
          skusToUpdate.push({ id: existing.id, price: sku.price, stock: sku.stock, image: sku.image })
        } else {
          skusToCreate.push(sku)
        }
      }

      skusToUpdate.sort((a, b) => a.id - b.id)

      const now = new Date()
      const { name, basePrice, virtualPrice, brandId, images, variants, categories, publishedAt } = params.data

      if (skuIdsToDelete.length > 0) {
        await tx.sKU.updateMany({
          where: { id: { in: skuIdsToDelete }, deletedAt: null },
          data: { deletedAt: now, deletedById: params.updatedById },
        })
      }

      for (const sku of skusToUpdate) {
        await tx.sKU.update({
          where: { id: sku.id },
          data: { price: sku.price, stock: sku.stock, image: sku.image, updatedById: params.updatedById },
        })
      }

      if (skusToCreate.length > 0) {
        await tx.sKU.createMany({
          data: skusToCreate.map((sku) => ({
            ...sku,
            productId: params.id,
            createdById: lockedProduct.createdById,
            updatedById: params.updatedById,
          })),
        })
      }

      return tx.product.update({
        where: { id: params.id, deletedAt: null },
        data: {
          name,
          basePrice,
          virtualPrice,
          brandId,
          images,
          variants,
          categories: { set: categories?.map((id) => ({ id })) },
          updatedById: params.updatedById,
          ...(publishedAt !== undefined ? { publishedAt } : {}),
        },
        include: this.buildDetailInclude(params.languageId),
      })
    })
  }

  delete(params: { id: number; deletedById: number }, isHard?: boolean): Promise<ProductType> {
    return isHard
      ? this.prismaService.product.delete({ where: { id: params.id } })
      : this.prismaService.$transaction(async (tx) => {
          const now = new Date()
          const deletedProduct = await tx.product.update({
            where: { id: params.id, deletedAt: null },
            data: { deletedAt: now, deletedById: params.deletedById },
          })
          await tx.sKU.updateMany({
            where: { productId: params.id, deletedAt: null },
            data: { deletedAt: now, deletedById: params.deletedById },
          })
          await tx.productTranslation.updateMany({
            where: { productId: params.id, deletedAt: null },
            data: { deletedAt: now, deletedById: params.deletedById },
          })
          return deletedProduct
        })
  }
}
