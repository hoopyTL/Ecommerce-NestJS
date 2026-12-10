import { Injectable } from '@nestjs/common'
import { GetOrderDetailResType, GetOrderListQueryType, GetOrderListResType } from './order.model'
import { OrderRepo } from './order.repo'
import { OrderNotFoundException } from './order.error'

@Injectable()
export class OrderService {
  constructor(private readonly orderRepo: OrderRepo) {}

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
}
