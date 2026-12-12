import { Injectable } from '@nestjs/common'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { GetPaymentDetailResType } from './payment.model'
import { PaymentRepo } from './payment.repo'
import { ForbiddenAccessException } from 'src/shared/error'
import { PaymentNotFoundException } from './payment.error'
import { calculateExpectedPaymentAmount } from './payment.helper'
import { getPaymentExpiresAt } from 'src/shared/constants/payment.constant'
import { envConfig } from 'src/shared/config/env.config'

@Injectable()
export class PaymentService {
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
}
