import { Injectable } from '@nestjs/common'
import { OrderStatusType } from 'src/shared/constants/order.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { GetOrderDetailResType, GetOrderListResType } from './order.model'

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

const ORDER_ITEMS_INCLUDE = { items: { orderBy: { id: 'asc' as const } } }
const ORDER_DETAIL_INCLUDE = {
  ...ORDER_ITEMS_INCLUDE,
  payment: { select: { id: true, status: true, createdAt: true } },
}

@Injectable()
export class OrderRepo {
  constructor(private readonly prismaService: PrismaService) {}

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
}
