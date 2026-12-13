import { Injectable } from '@nestjs/common'
import { OrderStatus, OrderStatusType } from 'src/shared/constants/order.constant'
import { isPaymentExpired, PaymentStatus, PaymentStatusType } from 'src/shared/constants/payment.constant'
import { SharedPaymentRepository } from 'src/shared/repositories/shared-payment.repo'
import { PrismaService } from 'src/shared/services/prisma.service'
import { WebhookPaymentBodyType } from './payment.model'
import {
  calculateExpectedPaymentAmount,
  extractPaymentId,
  normalizeOptionalText,
  parseSepayTransactionDate,
} from './payment.helper'
import { isUniqueConstraintPrismaError } from 'src/shared/helpers'

export interface PaymentDetailRow {
  id: number
  status: PaymentStatusType
  createdAt: Date
  updatedAt: Date
  orders: Array<{
    id: number
    userId: number
    shopId: number | null
    status: OrderStatusType
    createdAt: Date
    items: Array<{
      skuPrice: number
      quantity: number
    }>
  }>
}

export interface ProcessWebhookParams {
  body: WebhookPaymentBodyType
  rawBody: string
  prefix: string
  expireMs: number
  now?: Date
}

export type ProcessWebhookResult =
  | { status: 'PROCESSED'; paymentId: number; buyerUserId: number }
  | { status: 'ALREADY_PROCESSED' }
  | { status: 'IGNORED_OUTGOING' }
  | { status: 'INVALID_PAYMENT_CODE' }
  | { status: 'PAYMENT_NOT_FOUND'; paymentId: number }
  | { status: 'PAYMENT_ALREADY_PROCESSED'; paymentId: number; currentStatus: PaymentStatusType }
  | { status: 'PRICE_NOT_MATCH'; paymentId: number; expectedTotal: number; receivedAmount: number }
  | { status: 'PAYMENT_EXPIRED'; paymentId: number; cancelledOrderIds: number[] }

@Injectable()
export class PaymentRepo {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly sharedPaymentRepo: SharedPaymentRepository,
  ) {}

  findDetailById(paymentId: number): Promise<PaymentDetailRow | null> {
    return this.prismaService.payment.findUnique({
      where: { id: paymentId },
      select: {
        id: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        orders: {
          where: { deletedAt: null },
          orderBy: { id: 'asc' },
          select: {
            id: true,
            userId: true,
            shopId: true,
            status: true,
            createdAt: true,
            items: {
              orderBy: { id: 'asc' },
              select: { skuPrice: true, quantity: true },
            },
          },
        },
      },
    })
  }

  async processWebhook(params: ProcessWebhookParams): Promise<ProcessWebhookResult> {
    const { body, rawBody, prefix, expireMs, now } = params
    const transactionDate = parseSepayTransactionDate(body.transactionDate)
    if (!transactionDate) {
      throw new Error('Invalid transactionDate')
    }

    try {
      return await this.prismaService.$transaction(async (tx) => {
        // 1. Insert Payment transaction - Idempotency Gate
        await tx.paymentTransaction.create({
          data: {
            gateway: body.gateway.trim(),
            externalId: String(body.id),
            transactionDate,
            accountNumber: normalizeOptionalText(body.accountNumber),
            subAccount: normalizeOptionalText(body.subAccount),
            code: normalizeOptionalText(body.code),
            transactionContent: normalizeOptionalText(body.content),
            referenceNumber: normalizeOptionalText(body.referenceCode),
            amountIn: body.transferType === 'in' ? body.transferAmount : 0,
            amountOut: body.transferType === 'out' ? body.transferAmount : 0,
            accumulated: body.accumulated ?? 0,
            body: rawBody,
          },
        })

        // 2. Business Validations
        // Ignore outgoing transactions
        if (body.transferType !== 'in') {
          return {
            status: 'IGNORED_OUTGOING',
          }
        }

        // Extract payment ID
        const paymentId = extractPaymentId({
          code: body.code,
          content: body.content,
          prefix,
        })

        if (paymentId === null) {
          return {
            status: 'INVALID_PAYMENT_CODE',
          }
        }

        // Lock payment and orders
        const { payment, orders: lockedOrders } = await this.sharedPaymentRepo.lockPaymentAndOrdersInTx(tx, paymentId)

        if (!payment) {
          return {
            status: 'PAYMENT_NOT_FOUND',
            paymentId,
          }
        }

        // Validate current state
        if (payment.status !== PaymentStatus.PENDING) {
          return {
            status: 'PAYMENT_ALREADY_PROCESSED',
            paymentId,
            currentStatus: payment.status,
          }
        }

        const pendingOrders = lockedOrders.filter((o) => o.status === OrderStatus.PENDING_PAYMENT)
        if (pendingOrders.length === 0) {
          return {
            status: 'PAYMENT_ALREADY_PROCESSED',
            paymentId,
            currentStatus: payment.status,
          }
        }

        // Strict Expiry
        const effectiveNow = now ?? payment.dbNow
        if (isPaymentExpired(payment.createdAt, effectiveNow, expireMs)) {
          const cancelledOrderIds = await this.sharedPaymentRepo.cancelPaymentSessionInTx(tx, {
            paymentId,
            lockedOrders,
            actorUserId: null,
          })
          return {
            status: 'PAYMENT_EXPIRED',
            paymentId,
            cancelledOrderIds,
          }
        }

        // 3. Reconciliation
        const pendingOrderIds = pendingOrders.map((order) => order.id)
        const snapshots = await tx.productSKUSnapshot.findMany({
          where: {
            orderId: {
              in: pendingOrderIds,
            },
          },
          select: {
            skuPrice: true,
            quantity: true,
          },
        })
        const expectedTotal = calculateExpectedPaymentAmount(snapshots)
        if (body.transferAmount !== expectedTotal) {
          return {
            status: 'PRICE_NOT_MATCH',
            paymentId,
            expectedTotal,
            receivedAmount: body.transferAmount,
          }
        }

        await tx.payment.updateMany({
          where: {
            id: paymentId,
            status: PaymentStatus.PENDING,
          },
          data: {
            status: PaymentStatus.SUCCESS,
          },
        })

        await tx.order.updateMany({
          where: {
            id: {
              in: pendingOrderIds,
            },
            status: OrderStatus.PENDING_PAYMENT,
          },
          data: {
            status: OrderStatus.PENDING_PICKUP,
          },
        })

        return {
          status: 'PROCESSED',
          paymentId,
          buyerUserId: pendingOrders[0].userId,
        }
      })
    } catch (error) {
      if (isUniqueConstraintPrismaError(error)) {
        return {
          status: 'ALREADY_PROCESSED',
        }
      }
      throw error
    }
  }

  async findExpiredPendingPaymentIds(expireMs: number, batchSize = 100, now?: Date): Promise<number[]> {
    // Deterministic testing
    if (now !== undefined) {
      const cutoffDate = new Date(now.getTime() - expireMs)

      const rows = await this.prismaService.payment.findMany({
        where: {
          status: PaymentStatus.PENDING,
          createdAt: {
            lte: cutoffDate,
          },
        },
        select: {
          id: true,
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: batchSize,
      })

      return rows.map((row) => row.id)
    }

    // Production: PostgreSQL clock
    const rows = await this.prismaService.$queryRaw<{ id: number }[]>`
      SELECT id
      FROM "Payment"
      WHERE status = 'PENDING'::"PaymentStatus"
        AND "createdAt" <= (NOW() AT TIME ZONE 'UTC') - (${expireMs} * INTERVAL '1 millisecond')
      ORDER BY "createdAt" ASC, id ASC
      LIMIT ${batchSize}
    `
    return rows.map((row) => row.id)
  }
}
