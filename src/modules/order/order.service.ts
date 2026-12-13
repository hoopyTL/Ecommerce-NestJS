import { Injectable } from '@nestjs/common'
import { isForeignKeyConstraintPrismaError, isNotFoundPrismaError } from 'src/shared/helpers'
import {
  CannotCancelOrderException,
  CannotOrderOwnProductException,
  NotFoundCartItemException,
  NotFoundProductException,
  NotFoundSKUException,
  OrderNotFoundException,
  OutOfStockSKUException,
  ShopNotAvailableException,
  SKUNotBelongToShopException,
} from './order.error'
import {
  CancelOrderResType,
  CreateOrderBodyType,
  CreateOrderResType,
  GetOrderDetailResType,
  GetOrderListQueryType,
  GetOrderListResType,
} from './order.model'
import { CancelOrderFailureStatus, CreateOrderFailureStatus, OrderRepo } from './order.repo'
import { PaymentProducer } from '../payment/payment.producer'

@Injectable()
export class OrderService {
  constructor(
    private readonly orderRepo: OrderRepo,
    private readonly paymentProducer: PaymentProducer,
  ) {}

  private throwCreateOrderFailure(status: CreateOrderFailureStatus): never {
    switch (status) {
      case 'NOT_FOUND_CART_ITEM':
        throw NotFoundCartItemException
      case 'NOT_FOUND_SKU':
        throw NotFoundSKUException
      case 'NOT_FOUND_PRODUCT':
        throw NotFoundProductException
      case 'CANNOT_ORDER_OWN_PRODUCT':
        throw CannotOrderOwnProductException
      case 'SKU_NOT_BELONG_TO_SHOP':
        throw SKUNotBelongToShopException
      case 'SHOP_NOT_AVAILABLE':
        throw ShopNotAvailableException
      case 'OUT_OF_STOCK':
        throw OutOfStockSKUException
      default: {
        const exhaustiveCheck: never = status
        throw new Error(`Unhandled create order failure status: ${String(exhaustiveCheck)}`)
      }
    }
  }

  list(params: { userId: number; query: GetOrderListQueryType }): Promise<GetOrderListResType> {
    const { userId, query } = params
    return this.orderRepo.listByUser({ userId, page: query.page, limit: query.limit, status: query.status })
  }

  async getDetail(params: { orderId: number; userId: number }): Promise<GetOrderDetailResType> {
    const { orderId, userId } = params
    const result = await this.orderRepo.findDetailByIdAndUser({ orderId, userId })
    if (!result) {
      throw OrderNotFoundException
    }
    return result
  }

  async create(params: { userId: number; body: CreateOrderBodyType }): Promise<CreateOrderResType> {
    const { userId, body } = params
    let result: Awaited<ReturnType<OrderRepo['create']>>
    try {
      result = await this.orderRepo.create({ userId, body })
    } catch (error) {
      if (isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundSKUException
      }
      if (isNotFoundPrismaError(error)) {
        throw NotFoundCartItemException
      }
      throw error
    }

    if (result.status !== 'OK') {
      this.throwCreateOrderFailure(result.status)
    }

    // Post-commit best-effort delayed expiry job (Dual-Write Strategy C)
    await this.paymentProducer.addCancelPaymentJob(result.data.paymentId)
    return result.data
  }

  private throwCancelOrderFailure(status: CancelOrderFailureStatus): never {
    switch (status) {
      case 'ORDER_NOT_FOUND':
        throw OrderNotFoundException
      case 'CANNOT_CANCEL_ORDER':
        throw CannotCancelOrderException
      default: {
        const exhaustiveCheck: never = status
        throw new Error(`Unhandled cancel order failure status: ${String(exhaustiveCheck)}`)
      }
    }
  }

  async cancel(params: { orderId: number; userId: number }): Promise<CancelOrderResType> {
    const result = await this.orderRepo.cancelByBuyer(params)
    if (result.status !== 'OK') {
      this.throwCancelOrderFailure(result.status)
    }
    await this.paymentProducer.removeCancelPaymentJob(result.data.paymentId) // remove job to cancel payment
    return result.data
  }
}
