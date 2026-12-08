import { Injectable } from '@nestjs/common'
import { ALL_LANGUAGE_CODE } from 'src/shared/constants/other.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { CartGroupByShopType, GetCartResType } from './cart.model'

export interface CartListParams {
  userId: number
  page: number
  limit: number
  languageId: string
}

@Injectable()
export class CartRepo {
  constructor(private readonly prismaService: PrismaService) {}

  private buildTranslationWhere(languageId: string) {
    return languageId === ALL_LANGUAGE_CODE ? { deletedAt: null } : { languageId, deletedAt: null }
  }

  async list(params: CartListParams): Promise<GetCartResType> {
    const { userId, page, limit, languageId } = params
    const skip = (page - 1) * limit
    const now = new Date()
    const [countResult, shopRows] = await Promise.all([
      this.prismaService.$queryRaw<{ totalItems: number }[]>`
                SELECT COUNT(DISTINCT p."createdById")::int AS "totalItems"
                FROM "CartItem" c
                INNER JOIN "SKU" s ON s.id = c."skuId"
                INNER JOIN "Product" p ON p.id = s."productId"
                WHERE c."userId" = ${userId}
                  AND s."deletedAt" IS NULL
                  AND p."deletedAt" IS NULL
                  AND p."publishedAt" IS NOT NULL
                  AND p."publishedAt" <= ${now}
            `,
      this.prismaService.$queryRaw<{ shopId: number }[]>`
                SELECT p."createdById" AS "shopId"
                FROM "CartItem" c
                INNER JOIN "SKU" s ON s.id = c."skuId"
                INNER JOIN "Product" p ON p.id = s."productId"
                WHERE c."userId" = ${userId}
                  AND s."deletedAt" IS NULL
                  AND p."deletedAt" IS NULL
                  AND p."publishedAt" IS NOT NULL
                  AND p."publishedAt" <= ${now}
                GROUP BY p."createdById"
                ORDER BY MAX(c."updatedAt") DESC, p."createdById" DESC
                LIMIT ${limit} OFFSET ${skip}
            `,
    ])
    const totalItems = countResult[0]?.totalItems ?? 0
    const shopIds = shopRows.map((row) => row.shopId)
    if (shopIds.length === 0) {
      return { data: [], totalItems, page, limit, totalPages: Math.ceil(totalItems / limit) }
    }

    const cartItems = await this.prismaService.cartItem.findMany({
      where: {
        userId,
        sku: {
          deletedAt: null,
          product: { deletedAt: null, publishedAt: { not: null, lte: now }, createdById: { in: shopIds } },
        },
      },
      include: {
        sku: {
          include: {
            product: {
              include: {
                productTranslations: { where: this.buildTranslationWhere(languageId) },
                createdBy: { select: { id: true, name: true, avatar: true } },
              },
            },
          },
        },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
    })

    const groupMap = new Map<number, CartGroupByShopType>()

    for (const item of cartItems) {
      const { createdBy: shop, ...product } = item.sku.product

      let group = groupMap.get(shop.id)

      if (!group) {
        group = {
          shop,
          cartItems: [],
        }

        groupMap.set(shop.id, group)
      }

      group.cartItems.push({
        ...item,
        sku: {
          ...item.sku,
          product,
        },
      })
    }

    const data = shopIds
      .map((shopId) => groupMap.get(shopId))
      .filter((group): group is CartGroupByShopType => group !== undefined)

    return { data, totalItems, page, limit, totalPages: Math.ceil(totalItems / limit) }
  }
}
