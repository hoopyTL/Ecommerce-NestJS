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

@Injectable()
export class PaymentService {
  private readonly logger = new Logger(PaymentService.name)

  constructor(
    private readonly paymentRepo: PaymentRepo,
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
        // Slice 6 Push-as-Hint hook: notify result.buyerUserId for result.paymentId
        break
      default: {
        const exhaustiveCheck: never = result
        throw new Error(`Unhandled webhook status: ${String(exhaustiveCheck)}`)
      }
    }

    // F4: Remove delayed job after commit.
    // Slice 6: Push-as-Hint notification.

    return {
      success: true,
      status: result.status,
      message: WEBHOOK_MESSAGES[result.status],
    }
  }
}
