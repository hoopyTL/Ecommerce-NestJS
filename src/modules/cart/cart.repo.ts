import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { ALL_LANGUAGE_CODE } from 'src/shared/constants/other.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import {
  AddToCartBodyType,
  CartGroupByShopType,
  CartItemType,
  GetCartResType,
  UpdateCartItemBodyType,
} from './cart.model'

export const CART_MUTATION_LOCK_NAMESPACE = 1001

export type SKUValidationFailureStatus =
  'NOT_FOUND_SKU' | 'NOT_FOUND_PRODUCT' | 'DIFFERENT_PRODUCT_SKU' | 'OWN_PRODUCT' | 'OUT_OF_STOCK'

export type UpsertCartItemResult =
  | { status: 'OK'; data: CartItemType }
  | { status: Exclude<SKUValidationFailureStatus, 'DIFFERENT_PRODUCT_SKU'> | 'INVALID_QUANTITY' }

export type UpdateCartItemResult =
  | { status: 'OK'; data: CartItemType }
  | { status: 'NOT_FOUND_CART_ITEM' | SKUValidationFailureStatus | 'INVALID_QUANTITY' }

type ValidateActiveSKUResult =
  | { ok: true; sku: { id: number; stock: number; productId: number } }
  | { ok: false; status: SKUValidationFailureStatus }

export interface CartListParams {
  userId: number
  page: number
  limit: number
  languageId: string
}

export interface CartCreateParams {
  userId: number
  body: AddToCartBodyType
}

export interface CartUpdateParams {
  userId: number
  cartItemId: number
  body: UpdateCartItemBodyType
}

export interface CartDeleteParams {
  userId: number
  cartItemIds: number[]
}

@Injectable()
export class CartRepo {
  constructor(private readonly prismaService: PrismaService) {}

  private buildTranslationWhere(languageId: string) {
    return languageId === ALL_LANGUAGE_CODE ? { deletedAt: null } : { languageId, deletedAt: null }
  }

  private async acquireUserCartLock(tx: Prisma.TransactionClient, userId: number): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CART_MUTATION_LOCK_NAMESPACE}::int4, ${userId}::int4)`
  }

  private async validateActiveSKUInTx(
    tx: Prisma.TransactionClient,
    params: { skuId: number; userId: number; now: Date; expectedProductId?: number },
  ): Promise<ValidateActiveSKUResult> {
    const { skuId, userId, now, expectedProductId } = params
    const sku = await tx.sKU.findUnique({
      where: { id: skuId, deletedAt: null },
      select: {
        id: true,
        stock: true,
        productId: true,
        product: { select: { id: true, deletedAt: true, publishedAt: true, createdById: true } },
      },
    })

    if (!sku) {
      return { ok: false, status: 'NOT_FOUND_SKU' }
    }
    if (sku.product.deletedAt !== null || sku.product.publishedAt === null || sku.product.publishedAt > now) {
      return { ok: false, status: 'NOT_FOUND_PRODUCT' }
    }
    if (expectedProductId !== undefined && sku.product.id !== expectedProductId) {
      return { ok: false, status: 'DIFFERENT_PRODUCT_SKU' }
    }
    if (sku.product.createdById === userId) {
      return { ok: false, status: 'OWN_PRODUCT' }
    }
    if (sku.stock <= 0) {
      return { ok: false, status: 'OUT_OF_STOCK' }
    }

    return { ok: true, sku: { id: sku.id, stock: sku.stock, productId: sku.productId } }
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

  async create(params: CartCreateParams): Promise<UpsertCartItemResult> {
    const {
      userId,
      body: { skuId, quantity },
    } = params

    return this.prismaService.$transaction<UpsertCartItemResult>(async (tx) => {
      await this.acquireUserCartLock(tx, userId)
      const now = new Date()
      const skuValidation = await this.validateActiveSKUInTx(tx, { skuId, userId, now })
      if (!skuValidation.ok) {
        if (skuValidation.status === 'DIFFERENT_PRODUCT_SKU') {
          return { status: 'NOT_FOUND_SKU' }
        }
        return { status: skuValidation.status }
      }

      const existingRows = await tx.$queryRaw<Array<{ id: number; quantity: number }>>`
        SELECT id, quantity FROM "CartItem" WHERE "userId" = ${userId} AND "skuId" = ${skuId} FOR UPDATE
      `
      const existing = existingRows[0]
      const targetQuantity = (existing?.quantity ?? 0) + quantity
      if (targetQuantity > skuValidation.sku.stock) {
        return { status: 'INVALID_QUANTITY' }
      }

      const cartItem = existing
        ? await tx.cartItem.update({
            where: { id: existing.id },
            data: { quantity: targetQuantity },
          })
        : await tx.cartItem.create({
            data: { userId, skuId, quantity },
          })

      return { status: 'OK', data: cartItem }
    })
  }

  async update(params: CartUpdateParams): Promise<UpdateCartItemResult> {
    const {
      userId,
      cartItemId,
      body: { skuId, quantity },
    } = params

    return this.prismaService.$transaction<UpdateCartItemResult>(async (tx) => {
      await this.acquireUserCartLock(tx, userId)
      const now = new Date()
      const lockedRows = await tx.$queryRaw<Array<{ id: number; skuId: number; quantity: number }>>`
        SELECT id, "skuId", quantity FROM "CartItem" WHERE "userId" = ${userId} AND (id = ${cartItemId} OR "skuId" = ${skuId}) ORDER BY id ASC FOR UPDATE
      `
      const currentItem = lockedRows.find((row) => row.id === cartItemId)
      if (!currentItem) {
        return { status: 'NOT_FOUND_CART_ITEM' }
      }

      let expectedProductId: number | undefined
      if (skuId !== currentItem.skuId) {
        const currentSku = await tx.sKU.findUnique({
          where: { id: currentItem.skuId },
          select: { productId: true },
        })
        expectedProductId = currentSku?.productId
      }

      const skuValidation = await this.validateActiveSKUInTx(tx, { skuId, userId, now, expectedProductId })
      if (!skuValidation.ok) {
        return { status: skuValidation.status }
      }

      const targetItem = lockedRows.find((row) => row.skuId === skuId && row.id !== cartItemId)
      if (targetItem) {
        const mergedQuantity = targetItem.quantity + quantity
        if (mergedQuantity > skuValidation.sku.stock) {
          return { status: 'INVALID_QUANTITY' }
        }
        await tx.cartItem.delete({ where: { id: currentItem.id } })
        const merged = await tx.cartItem.update({
          where: { id: targetItem.id },
          data: { quantity: mergedQuantity },
        })
        return { status: 'OK', data: merged }
      }

      if (quantity > skuValidation.sku.stock) {
        return { status: 'INVALID_QUANTITY' }
      }
      const updated = await tx.cartItem.update({
        where: { id: currentItem.id },
        data: { skuId, quantity },
      })
      return { status: 'OK', data: updated }
    })
  }

  async delete(params: CartDeleteParams): Promise<{ count: number }> {
    const { userId, cartItemIds } = params
    const uniqueIds = Array.from(new Set(cartItemIds))
    if (uniqueIds.length === 0) {
      return { count: 0 }
    }
    return this.prismaService.$transaction(async (tx) => {
      await this.acquireUserCartLock(tx, userId)
      const deleted = await tx.cartItem.deleteMany({
        where: {
          id: { in: uniqueIds },
          userId,
        },
      })
      return { count: deleted.count }
    })
  }
}
