import { Injectable } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { OrderStatus, OrderStatusType } from 'src/shared/constants/order.constant'
import {
  getPaymentExpiresAt,
  isPaymentExpired,
  PaymentStatus,
  PaymentStatusType,
} from 'src/shared/constants/payment.constant'
import { PrismaService } from 'src/shared/services/prisma.service'

export interface LockedPaymentRow {
  id: number
  status: PaymentStatusType
  createdAt: Date
  dbNow: Date
}

export interface LockedOrderRow {
  id: number
  userId: number
  shopId: number | null
  status: OrderStatusType
  paymentId: number
}

export interface RestorableSnapshotItem {
  skuId: number | null
  quantity: number
}

export interface LockedPaymentAndOrdersResult {
  payment: LockedPaymentRow | null
  orders: LockedOrderRow[]
}

export type CancelExpiredPaymentResult =
  | { status: 'CANCELLED'; paymentId: number; cancelledOrderIds: number[] }
  | { status: 'SKIPPED'; reason: 'NOT_FOUND' | 'NOT_PENDING' }
  | { status: 'NOT_EXPIRED'; paymentId: number; expiresAt: Date; remainingMs: number }

@Injectable()
export class SharedPaymentRepository {
  constructor(private readonly prismaService: PrismaService) {}

  async lockPaymentAndOrdersInTx(
    tx: Prisma.TransactionClient,
    paymentId: number,
  ): Promise<LockedPaymentAndOrdersResult> {
    // 1. Lock Payment
    const [payment] = await tx.$queryRaw<
      LockedPaymentRow[]
    >`SELECT id, status, "createdAt", (NOW() AT TIME ZONE 'UTC') AS "dbNow" FROM "Payment" WHERE id = ${paymentId} FOR UPDATE`

    // 2. Early return if not found
    if (!payment) {
      return { payment: null, orders: [] }
    }

    // 3. Lock all active orders of this payment in deterministic id ASC order
    const orders = await tx.$queryRaw<
      LockedOrderRow[]
    >`SELECT id, "userId", "shopId", status, "paymentId" FROM "Order" WHERE "paymentId" = ${paymentId} AND "deletedAt" IS NULL ORDER BY id ASC FOR UPDATE`

    return { payment, orders }
  }

  async restoreSKUStockInTx(tx: Prisma.TransactionClient, items: ReadonlyArray<RestorableSnapshotItem>): Promise<void> {
    const qtyBySkuId = new Map<number, number>()
    for (const item of items) {
      if (item.skuId === null) continue
      const currentQty = qtyBySkuId.get(item.skuId) ?? 0
      qtyBySkuId.set(item.skuId, currentQty + item.quantity)
    }

    const sortedEntries = Array.from(qtyBySkuId.entries()).sort((a, b) => a[0] - b[0])
    for (const [skuId, quantity] of sortedEntries) {
      await tx.sKU.updateMany({
        where: { id: skuId, deletedAt: null },
        data: { stock: { increment: quantity } },
      })
    }
  }

  async cancelPaymentSessionInTx(
    tx: Prisma.TransactionClient,
    params: {
      paymentId: number
      lockedOrders: ReadonlyArray<LockedOrderRow>
      actorUserId: number | null
    },
  ): Promise<number[]> {
    const { paymentId, lockedOrders, actorUserId } = params

    // 1. Orders is in PENDING status
    const pendingOrderIds = lockedOrders
      .filter((order) => order.status === OrderStatus.PENDING_PAYMENT)
      .map((order) => order.id)

    // 2. Update status of PENDING orders to CANCELLED
    if (pendingOrderIds.length > 0) {
      await tx.order.updateMany({
        where: { id: { in: pendingOrderIds } },
        data: { status: OrderStatus.CANCELLED, updatedById: actorUserId },
      })
    }

    // 3. Update status of Payment to FAILED
    await tx.payment.updateMany({
      where: { id: paymentId, status: PaymentStatus.PENDING },
      data: { status: PaymentStatus.FAILED },
    })

    // 4. Restore SKU stock
    if (pendingOrderIds.length > 0) {
      const snapshots = await tx.productSKUSnapshot.findMany({
        where: { orderId: { in: pendingOrderIds } },
        select: {
          skuId: true,
          quantity: true,
        },
      })
      await this.restoreSKUStockInTx(tx, snapshots)
    }

    // 5. Return cancelled order ids
    return pendingOrderIds
  }

  cancelExpiredPayment(
    paymentId: number,
    options: { expireMs: number; now?: Date },
  ): Promise<CancelExpiredPaymentResult> {
    return this.prismaService.$transaction(async (tx) => {
      // 1. Lock Payment and Orders
      const { payment, orders } = await this.lockPaymentAndOrdersInTx(tx, paymentId)
      if (!payment) {
        return { status: 'SKIPPED', reason: 'NOT_FOUND' }
      }
      if (payment.status !== PaymentStatus.PENDING) {
        return { status: 'SKIPPED', reason: 'NOT_PENDING' }
      }

      // 2. Check Payment is expired
      const effectiveNow = options.now ?? payment.dbNow
      const expiresAt = getPaymentExpiresAt(payment.createdAt, options.expireMs)
      if (!isPaymentExpired(payment.createdAt, effectiveNow, options.expireMs)) {
        return {
          status: 'NOT_EXPIRED',
          paymentId: payment.id,
          expiresAt,
          remainingMs: Math.max(0, expiresAt.getTime() - effectiveNow.getTime()),
        }
      }

      // 3. Cancel Payment session
      const cancelledOrderIds = await this.cancelPaymentSessionInTx(tx, {
        paymentId: payment.id,
        lockedOrders: orders,
        actorUserId: null,
      })
      return { status: 'CANCELLED', paymentId: payment.id, cancelledOrderIds }
    })
  }
}
