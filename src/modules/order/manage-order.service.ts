import { Injectable } from '@nestjs/common'
import { OrderStatusType } from 'src/shared/constants/order.constant'
import { ForbiddenAccessException } from 'src/shared/error'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { InvalidOrderStatusTransitionException, OrderNotFoundException } from './order.error'
import {
  GetManageOrderListQueryType,
  GetOrderDetailResType,
  GetOrderListResType,
  UpdateOrderStatusResType,
} from './order.model'
import { OrderRepo, UpdateOrderStatusFailureStatus } from './order.repo'
import { PaymentProducer } from '../payment/payment.producer'

@Injectable()
export class ManageOrderService {
  constructor(
    private readonly orderRepo: OrderRepo,
    private readonly paymentProducer: PaymentProducer,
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

  private throwUpdateStatusFailure(status: UpdateOrderStatusFailureStatus): never {
    switch (status) {
      case 'ORDER_NOT_FOUND':
        throw OrderNotFoundException
      case 'INVALID_STATUS_TRANSITION':
        throw InvalidOrderStatusTransitionException
      case 'FORBIDDEN_PENDING_PAYMENT_CANCEL':
        throw ForbiddenAccessException
      default: {
        const exhaustiveCheck: never = status
        throw new Error(`Unhandled manage order status failure: ${String(exhaustiveCheck)}`)
      }
    }
  }

  async list(params: { query: GetManageOrderListQueryType; actorUserId: number }): Promise<GetOrderListResType> {
    const { query, actorUserId } = params
    const isAdmin = await this.isAdmin(actorUserId)
    if (!isAdmin && query.shopId !== undefined && query.shopId !== actorUserId) {
      throw ForbiddenAccessException
    }

    const shopId = isAdmin ? query.shopId : actorUserId
    return this.orderRepo.listForManage({
      page: query.page,
      limit: query.limit,
      status: query.status,
      shopId,
      userId: query.userId,
    })
  }

  async getDetail(params: { orderId: number; actorUserId: number }): Promise<GetOrderDetailResType> {
    const { orderId, actorUserId } = params
    const [order, isAdmin] = await Promise.all([
      this.orderRepo.findDetailByIdForManage({ orderId }),
      this.isAdmin(actorUserId),
    ])
    if (!order || (!isAdmin && (order.shopId === null || order.shopId !== actorUserId))) {
      throw OrderNotFoundException
    }
    return order
  }

  async updateStatus(params: {
    orderId: number
    status: OrderStatusType
    actorUserId: number
  }): Promise<UpdateOrderStatusResType> {
    const { orderId, status, actorUserId } = params
    const isAdmin = await this.isAdmin(actorUserId)
    const result = await this.orderRepo.updateStatus({
      orderId,
      targetStatus: status,
      actorUserId,
      isAdmin,
    })
    if (result.status !== 'OK') {
      this.throwUpdateStatusFailure(result.status)
    }
    if (result.cancelledPaymentSession === true) {
      await this.paymentProducer.removeCancelPaymentJob(result.data.paymentId)
    }
    return result.data
  }
}
