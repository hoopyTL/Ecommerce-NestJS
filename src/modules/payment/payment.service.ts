import { Injectable, Logger } from '@nestjs/common'
import { envConfig } from 'src/shared/config/env.config'
import { getPaymentExpiresAt, WebhookPaymentStatusType } from 'src/shared/constants/payment.constant'
import { ForbiddenAccessException } from 'src/shared/error'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { PaymentNotFoundException } from './payment.error'
import { calculateExpectedPaymentAmount } from './payment.helper'
import { GetPaymentDetailResType, WebhookPaymentBodyType, WebhookPaymentResType } from './payment.model'
import { PaymentRepo } from './payment.repo'
import { PaymentProducer } from './payment.producer'
import { CancelExpiredPaymentResult, SharedPaymentRepository } from 'src/shared/repositories/shared-payment.repo'

const WEBHOOK_MESSAGES: Record<WebhookPaymentStatusType, string> = {
  PROCESSED: 'Payment processed successfully',
  ALREADY_PROCESSED: 'Transaction already processed',
  IGNORED_OUTGOING: 'Outgoing transaction ignored',
  INVALID_PAYMENT_CODE: 'Invalid payment code',
  PAYMENT_NOT_FOUND: 'Payment not found',
  PAYMENT_ALREADY_PROCESSED: 'Payment already processed',
  PRICE_NOT_MATCH: 'Payment amount does not match',
  PAYMENT_EXPIRED: 'Payment has expired',
}

export type SweepExpiredPaymentsResult = {
  scannedCount: number
  cancelledCount: number
  skippedCount: number
}

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name)

  constructor(
    private readonly paymentRepo: PaymentRepo,
    private readonly paymentProducer: PaymentProducer,
    private readonly sharedPaymentRepo: SharedPaymentRepository,
    private readonly sharedUserRepository: SharedUserRepository,
    private readonly sharedRoleRepository: SharedRoleRepository,
  ) {}

  private async isAdmin(actorUserId: number): Promise<boolean> {
    const [user, adminRoleId] = await Promise.all([
      this.sharedUserRepository.findUnique({ id: actorUserId }),
      this.sharedRoleRepository.getAdminRoleId(),
    ])
    if (!user) {
      throw ForbiddenAccessException
    }
    return user.roleId === adminRoleId
  }

  async getDetail(params: { paymentId: number; actorUserId: number }): Promise<GetPaymentDetailResType> {
    // 1. Fetch payment and verify live role
    const { paymentId, actorUserId } = params
    const [payment, isAdmin] = await Promise.all([
      this.paymentRepo.findDetailById(paymentId),
      this.isAdmin(actorUserId),
    ])
    if (!payment) {
      throw PaymentNotFoundException
    }
    // 2. Check ownership
    const isOwner = payment.orders.length > 0 && payment.orders.every((order) => order.userId === actorUserId)

    if (!isAdmin && !isOwner) {
      throw PaymentNotFoundException
    }

    // 3. Compute session totalAmount
    const totalAmount = calculateExpectedPaymentAmount(payment.orders.flatMap((o) => o.items))
    const paymentCode = `${envConfig.PAYMENT_CODE_PREFIX}${payment.id}`
    const expiresAt = getPaymentExpiresAt(payment.createdAt, envConfig.PAYMENT_EXPIRE_MS)

    return {
      id: payment.id,
      status: payment.status,
      paymentCode,
      totalAmount,
      expiresAt,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
      orders: payment.orders.map((order) => ({
        id: order.id,
        shopId: order.shopId,
        status: order.status,
        totalAmount: calculateExpectedPaymentAmount(order.items),
        createdAt: order.createdAt,
      })),
    }
  }

  async receiver(body: WebhookPaymentBodyType, rawBody?: string): Promise<WebhookPaymentResType> {
    const result = await this.paymentRepo.processWebhook({
      body,
      rawBody: rawBody ?? JSON.stringify(body),
      prefix: envConfig.PAYMENT_CODE_PREFIX,
      expireMs: envConfig.PAYMENT_EXPIRE_MS,
    })

    // Post-commit cleanup
    if (result.status === 'PROCESSED' || result.status === 'PAYMENT_EXPIRED') {
      await this.paymentProducer.removeCancelPaymentJob(result.paymentId)
    }

    switch (result.status) {
      case 'INVALID_PAYMENT_CODE':
        this.logger.warn(`Invalid payment code, externalId=${body.id}`)
        break

      case 'PAYMENT_NOT_FOUND':
        this.logger.warn(`Payment ${result.paymentId} not found`)
        break

      case 'PAYMENT_ALREADY_PROCESSED':
        this.logger.warn(`Payment ${result.paymentId} is ${result.currentStatus}`)
        break

      case 'PRICE_NOT_MATCH':
        this.logger.warn(
          `Payment ${result.paymentId}: expected=${result.expectedTotal}, received=${result.receivedAmount}`,
        )
        break

      case 'PAYMENT_EXPIRED':
        this.logger.warn(`Payment ${result.paymentId} expired`)
        break

      case 'ALREADY_PROCESSED':
        this.logger.warn(`Duplicate webhook ignored, gateway=${body.gateway.trim()}, externalId=${body.id}`)
        break
      case 'IGNORED_OUTGOING':
        this.logger.warn(`Outgoing transaction ignored, gateway=${body.gateway.trim()}, externalId=${body.id}`)
        break
      case 'PROCESSED':
        // Realtime notification hook: notify result.buyerUserId for result.paymentId once WebSocket gateway is enabled
        break
      default: {
        const exhaustiveCheck: never = result
        throw new Error(`Unhandled webhook status: ${String(exhaustiveCheck)}`)
      }
    }

    // Realtime notification hook for payment completion.

    return {
      success: true,
      status: result.status,
      message: WEBHOOK_MESSAGES[result.status],
    }
  }

  async cancelExpiredPayment(paymentId: number, now?: Date): Promise<CancelExpiredPaymentResult> {
    return this.sharedPaymentRepo.cancelExpiredPayment(paymentId, {
      expireMs: envConfig.PAYMENT_EXPIRE_MS,
      now,
    })
  }

  async cancelExpiredPayments(now?: Date, batchSize = 100): Promise<SweepExpiredPaymentsResult> {
    const expireMs = envConfig.PAYMENT_EXPIRE_MS

    // 1. Find expired payment candidates
    const paymentIds = await this.paymentRepo.findExpiredPendingPaymentIds(expireMs, batchSize, now)

    let cancelledCount = 0
    let skippedCount = 0

    // 2. Safely process each candidate
    for (const paymentId of paymentIds) {
      const result = await this.sharedPaymentRepo.cancelExpiredPayment(paymentId, {
        expireMs,
        now,
      })

      if (result.status === 'CANCELLED') {
        cancelledCount++
      } else {
        skippedCount++
      }
    }

    // 3. Return execution summary
    return {
      scannedCount: paymentIds.length,
      cancelledCount,
      skippedCount,
    }
  }
}
