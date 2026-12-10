import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { CART_MUTATION_LOCK_NAMESPACE } from 'src/modules/cart/cart.repo'
import { UserStatus } from 'src/shared/constants/auth.constant'
import { OrderStatus, OrderStatusType } from 'src/shared/constants/order.constant'
import { PaymentStatus } from 'src/shared/constants/payment.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import {
  CancelOrderResType,
  CreateOrderBodyType,
  CreateOrderResType,
  GetOrderDetailResType,
  GetOrderListResType,
  UpdateOrderStatusResType,
} from './order.model'

const ALLOWED_MANAGE_TRANSITIONS: Record<OrderStatusType, ReadonlyArray<OrderStatusType>> = {
  [OrderStatus.PENDING_PAYMENT]: [OrderStatus.CANCELLED],
  [OrderStatus.PENDING_PICKUP]: [OrderStatus.PENDING_DELIVERY, OrderStatus.CANCELLED],
  [OrderStatus.PENDING_DELIVERY]: [OrderStatus.DELIVERED],
  [OrderStatus.DELIVERED]: [OrderStatus.RETURNED],
  [OrderStatus.CANCELLED]: [],
  [OrderStatus.RETURNED]: [],
}

export interface BuyerOrderListParams {
  userId: number
  page: number
  limit: number
  status?: OrderStatusType
}

export interface BuyerOrderDetailParams {
  orderId: number
  userId: number
}

export interface OrderCreateParams {
  userId: number
  body: CreateOrderBodyType
}

export type CreateOrderFailureStatus =
  | 'NOT_FOUND_CART_ITEM'
  | 'NOT_FOUND_SKU'
  | 'NOT_FOUND_PRODUCT'
  | 'CANNOT_ORDER_OWN_PRODUCT'
  | 'SKU_NOT_BELONG_TO_SHOP'
  | 'SHOP_NOT_AVAILABLE'
  | 'OUT_OF_STOCK'

export type CreateOrderResult = { status: 'OK'; data: CreateOrderResType } | { status: CreateOrderFailureStatus }

export interface BuyerOrderCancelParams {
  orderId: number
  userId: number
}

export type CancelOrderFailureStatus = 'ORDER_NOT_FOUND' | 'CANNOT_CANCEL_ORDER'

export type CancelOrderResult = { status: 'OK'; data: CancelOrderResType } | { status: CancelOrderFailureStatus }

export interface ManageOrderListParams {
  page: number
  limit: number
  status?: OrderStatusType
  shopId?: number
  userId?: number
}

export interface ManageOrderDetailParams {
  orderId: number
}

export interface ManageOrderUpdateStatusParams {
  orderId: number
  targetStatus: OrderStatusType
  actorUserId: number
  isAdmin: boolean
}

export type UpdateOrderStatusFailureStatus =
  'ORDER_NOT_FOUND' | 'INVALID_STATUS_TRANSITION' | 'FORBIDDEN_PENDING_PAYMENT_CANCEL'

export type UpdateOrderStatusResult =
  { status: 'OK'; data: UpdateOrderStatusResType } | { status: UpdateOrderStatusFailureStatus }

interface LockedOrderRow {
  id: number
  userId: number
  shopId: number | null
  status: OrderStatusType
  paymentId: number
}

interface RestorableSnapshotItem {
  skuId: number | null
  quantity: number
}

class OrderOutOfStockRollbackError extends Error {
  constructor() {
    super('ORDER_OUT_OF_STOCK_ROLLBACK')
  }
}

const ORDER_ITEMS_INCLUDE = { items: { orderBy: { id: 'asc' as const } } }
const ORDER_DETAIL_INCLUDE = {
  ...ORDER_ITEMS_INCLUDE,
  payment: { select: { id: true, status: true, createdAt: true } },
}

@Injectable()
export class OrderRepo {
  constructor(private readonly prismaService: PrismaService) {}

  private async acquireUserCartLock(tx: Prisma.TransactionClient, userId: number): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CART_MUTATION_LOCK_NAMESPACE}::int4, ${userId}::int4)`
  }

  async listByUser(params: BuyerOrderListParams): Promise<GetOrderListResType> {
    const { userId, page, limit, status } = params
    const where = { userId, deletedAt: null, ...(status ? { status } : {}) }
    const [totalItems, data] = await Promise.all([
      this.prismaService.order.count({ where }),
      this.prismaService.order.findMany({
        where,
        include: ORDER_ITEMS_INCLUDE,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    ])
    return {
      data,
      totalItems,
      page,
      limit,
      totalPages: Math.ceil(totalItems / limit),
    }
  }

  findDetailByIdAndUser(params: BuyerOrderDetailParams): Promise<GetOrderDetailResType | null> {
    const { orderId, userId } = params
    return this.prismaService.order.findFirst({
      where: { id: orderId, userId, deletedAt: null },
      include: ORDER_DETAIL_INCLUDE,
    })
  }

  async create(params: OrderCreateParams): Promise<CreateOrderResult> {
    try {
      return await this.prismaService.$transaction<CreateOrderResult>(async (tx) => {
        const { body, userId } = params
        await this.acquireUserCartLock(tx, userId)
        const now = new Date()
        const allCartItemIds = body.flatMap((group) => group.cartItemIds)
        const cartItems = await tx.cartItem.findMany({
          where: { id: { in: allCartItemIds }, userId },
          include: {
            sku: {
              include: {
                product: {
                  include: {
                    createdBy: { select: { id: true, deletedAt: true, status: true } },
                    productTranslations: {
                      where: { deletedAt: null },
                      select: { id: true, name: true, description: true, languageId: true },
                    },
                  },
                },
              },
            },
          },
        })

        if (cartItems.length !== allCartItemIds.length) {
          return { status: 'NOT_FOUND_CART_ITEM' }
        }

        if (body.some((group) => group.shopId === userId)) {
          return { status: 'CANNOT_ORDER_OWN_PRODUCT' }
        }

        const cartItemMap = new Map(cartItems.map((item) => [item.id, item]))
        for (const group of body) {
          for (const cartItemId of group.cartItemIds) {
            const item = cartItemMap.get(cartItemId)
            if (!item) {
              return { status: 'NOT_FOUND_CART_ITEM' }
            }
            const { sku } = item
            const { product } = sku
            if (sku.deletedAt !== null) {
              return { status: 'NOT_FOUND_SKU' }
            }
            if (product.deletedAt !== null || product.publishedAt === null || product.publishedAt > now) {
              return { status: 'NOT_FOUND_PRODUCT' }
            }
            if (product.createdById === userId) {
              return { status: 'CANNOT_ORDER_OWN_PRODUCT' }
            }
            if (product.createdById !== group.shopId) {
              return { status: 'SKU_NOT_BELONG_TO_SHOP' }
            }
            if (product.createdBy.deletedAt !== null || product.createdBy.status !== UserStatus.ACTIVE) {
              return { status: 'SHOP_NOT_AVAILABLE' }
            }
          }
        }

        const sortedCartItems = [...cartItems].sort((a, b) => a.skuId - b.skuId)

        for (const item of sortedCartItems) {
          const updated = await tx.sKU.updateMany({
            where: { id: item.skuId, deletedAt: null, stock: { gte: item.quantity } },
            data: { stock: { decrement: item.quantity } },
          })
          if (updated.count === 0) {
            throw new OrderOutOfStockRollbackError()
          }
        }

        const payment = await tx.payment.create({
          data: { status: PaymentStatus.PENDING },
        })

        const orders: CreateOrderResType['orders'] = []
        for (const group of body) {
          const groupItems: typeof cartItems = []
          for (const cartItemId of group.cartItemIds) {
            const item = cartItemMap.get(cartItemId)
            if (!item) {
              return { status: 'NOT_FOUND_CART_ITEM' }
            }
            groupItems.push(item)
          }

          const uniqueProductIds = Array.from(new Set(groupItems.map((item) => item.sku.productId)))
          const order = await tx.order.create({
            data: {
              userId,
              shopId: group.shopId,
              paymentId: payment.id,
              status: OrderStatus.PENDING_PAYMENT,
              receiver: group.receiver,
              createdById: userId,
              items: {
                create: groupItems.map((item) => ({
                  productName: item.sku.product.name,
                  skuPrice: item.sku.price,
                  image: item.sku.image,
                  skuValue: item.sku.value,
                  skuId: item.skuId,
                  quantity: item.quantity,
                  productId: item.sku.productId,
                  productTranslations: item.sku.product.productTranslations,
                })),
              },
              products: {
                connect: uniqueProductIds.map((id) => ({ id })),
              },
            },
            include: ORDER_ITEMS_INCLUDE,
          })
          orders.push(order)
        }

        await tx.cartItem.deleteMany({
          where: { id: { in: allCartItemIds }, userId },
        })

        return {
          status: 'OK',
          data: {
            paymentId: payment.id,
            orders,
          },
        }
      })
    } catch (error) {
      if (error instanceof OrderOutOfStockRollbackError) {
        return { status: 'OUT_OF_STOCK' }
      }
      throw error
    }
  }

  private async restoreSKUStockInTx(
    tx: Prisma.TransactionClient,
    items: ReadonlyArray<RestorableSnapshotItem>,
  ): Promise<void> {
    const qtyBySkuId = new Map<number, number>()
    for (const item of items) {
      if (item.skuId === null) {
        continue
      }
      qtyBySkuId.set(item.skuId, (qtyBySkuId.get(item.skuId) ?? 0) + item.quantity)
    }
    const sortedEntries = Array.from(qtyBySkuId.entries()).sort(([a], [b]) => a - b)
    for (const [skuId, qty] of sortedEntries) {
      await tx.sKU.updateMany({
        where: { id: skuId, deletedAt: null },
        data: { stock: { increment: qty } },
      })
    }
  }

  private async cancelPaymentSessionInTx(
    tx: Prisma.TransactionClient,
    params: {
      paymentId: number
      lockedOrders: ReadonlyArray<LockedOrderRow>
      actorUserId: number
    },
  ): Promise<CancelOrderResType['orders']> {
    const { paymentId, lockedOrders, actorUserId } = params
    const pendingOrderIds = lockedOrders
      .filter((order) => order.status === OrderStatus.PENDING_PAYMENT)
      .map((order) => order.id)
    await tx.order.updateMany({
      where: { id: { in: pendingOrderIds } },
      data: { status: OrderStatus.CANCELLED, updatedById: actorUserId },
    })
    await tx.payment.updateMany({
      where: { id: paymentId, status: PaymentStatus.PENDING },
      data: { status: PaymentStatus.FAILED },
    })
    const snapshots = await tx.productSKUSnapshot.findMany({
      where: { orderId: { in: pendingOrderIds } },
      select: { skuId: true, quantity: true },
    })
    await this.restoreSKUStockInTx(tx, snapshots)
    return tx.order.findMany({
      where: { id: { in: pendingOrderIds } },
      include: ORDER_ITEMS_INCLUDE,
      orderBy: { id: 'asc' },
    })
  }

  cancelByBuyer(params: BuyerOrderCancelParams): Promise<CancelOrderResult> {
    const { orderId, userId } = params
    return this.prismaService.$transaction<CancelOrderResult>(async (tx) => {
      // 1. Initial read & ownership
      const initial = await tx.order.findFirst({
        where: { id: orderId, userId, deletedAt: null },
        select: { id: true, paymentId: true },
      })
      if (!initial) {
        return { status: 'ORDER_NOT_FOUND' }
      }
      // 2. Lock Payment
      await tx.$queryRaw`SELECT id, status FROM "Payment" WHERE id = ${initial.paymentId} FOR UPDATE`

      // 3. Lock all orders
      const lockedOrders = await tx.$queryRaw<
        LockedOrderRow[]
      >`SELECT id, "userId", "shopId", status, "paymentId" FROM "Order" WHERE "paymentId" = ${initial.paymentId} AND "deletedAt" IS NULL ORDER BY id ASC FOR UPDATE`
      const target = lockedOrders.find((order) => order.id === orderId)

      // 4. Re-check after lock
      if (!target || target.userId !== userId) {
        return { status: 'ORDER_NOT_FOUND' }
      }
      if (target.status !== OrderStatus.PENDING_PAYMENT) {
        return { status: 'CANNOT_CANCEL_ORDER' }
      }

      // 5. Cancel full payment session
      const orders = await this.cancelPaymentSessionInTx(tx, {
        paymentId: target.paymentId,
        lockedOrders,
        actorUserId: userId,
      })
      return { status: 'OK', data: { paymentId: target.paymentId, orders } }
    })
  }

  async listForManage(params: ManageOrderListParams): Promise<GetOrderListResType> {
    const { page, limit, status, shopId, userId } = params
    const where: Prisma.OrderWhereInput = { deletedAt: null }
    if (status !== undefined) where.status = status
    if (shopId !== undefined) where.shopId = shopId
    if (userId !== undefined) where.userId = userId
    const [totalItems, data] = await Promise.all([
      this.prismaService.order.count({ where }),
      this.prismaService.order.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: ORDER_ITEMS_INCLUDE,
      }),
    ])
    return {
      data,
      totalItems,
      page,
      limit,
      totalPages: Math.ceil(totalItems / limit),
    }
  }

  findDetailByIdForManage(params: ManageOrderDetailParams): Promise<GetOrderDetailResType | null> {
    const { orderId } = params
    return this.prismaService.order.findFirst({
      where: { id: orderId, deletedAt: null },
      include: ORDER_DETAIL_INCLUDE,
    })
  }

  updateStatus(params: ManageOrderUpdateStatusParams): Promise<UpdateOrderStatusResult> {
    const { orderId, targetStatus, actorUserId, isAdmin } = params
    return this.prismaService.$transaction<UpdateOrderStatusResult>(async (tx) => {
      // 1. Cancel order
      if (targetStatus === OrderStatus.CANCELLED) {
        const initial = await tx.order.findFirst({
          where: { id: orderId, deletedAt: null, ...(isAdmin ? {} : { shopId: actorUserId }) },
          select: { id: true, paymentId: true },
        })
        if (!initial) {
          return { status: 'ORDER_NOT_FOUND' }
        }

        await tx.$queryRaw`SELECT id, status FROM "Payment" WHERE id = ${initial.paymentId} FOR UPDATE`
        const lockedOrders = await tx.$queryRaw<
          LockedOrderRow[]
        >`SELECT id, "userId", "shopId", status, "paymentId" FROM "Order" WHERE "paymentId" = ${initial.paymentId} AND "deletedAt" IS NULL ORDER BY id ASC FOR UPDATE`
        const target = lockedOrders.find((order) => order.id === orderId)

        if (!target || (!isAdmin && (target.shopId === null || target.shopId !== actorUserId))) {
          return { status: 'ORDER_NOT_FOUND' }
        }
        if (!ALLOWED_MANAGE_TRANSITIONS[target.status].includes(targetStatus)) {
          return { status: 'INVALID_STATUS_TRANSITION' }
        }
        if (target.status === OrderStatus.PENDING_PAYMENT && !isAdmin) {
          return { status: 'FORBIDDEN_PENDING_PAYMENT_CANCEL' }
        }

        if (target.status === OrderStatus.PENDING_PAYMENT) {
          const cancelledOrders = await this.cancelPaymentSessionInTx(tx, {
            paymentId: target.paymentId,
            lockedOrders,
            actorUserId,
          })
          const targetOrder = cancelledOrders.find((order) => order.id === orderId)
          if (!targetOrder) {
            return { status: 'ORDER_NOT_FOUND' }
          }
          return { status: 'OK', data: targetOrder }
        }

        const updated = await tx.order.update({
          where: { id: orderId },
          data: { status: OrderStatus.CANCELLED, updatedById: actorUserId },
          include: ORDER_ITEMS_INCLUDE,
        })
        await this.restoreSKUStockInTx(tx, updated.items)
        return { status: 'OK', data: updated }
      }

      // Non-cancel cases
      const [target] = await tx.$queryRaw<
        LockedOrderRow[]
      >`SELECT id, "userId", "shopId", status, "paymentId" FROM "Order" WHERE id = ${orderId} AND "deletedAt" IS NULL FOR UPDATE`

      if (!target || (!isAdmin && (target.shopId === null || target.shopId !== actorUserId))) {
        return { status: 'ORDER_NOT_FOUND' }
      }
      if (!ALLOWED_MANAGE_TRANSITIONS[target.status].includes(targetStatus)) {
        return { status: 'INVALID_STATUS_TRANSITION' }
      }

      const updated = await tx.order.update({
        where: { id: orderId },
        data: { status: targetStatus, updatedById: actorUserId },
        include: ORDER_ITEMS_INCLUDE,
      })
      return { status: 'OK', data: updated }
    })
  }
}
