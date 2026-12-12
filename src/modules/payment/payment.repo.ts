import { Injectable } from '@nestjs/common'
import { OrderStatusType } from 'src/shared/constants/order.constant'
import { PaymentStatusType } from 'src/shared/constants/payment.constant'
import { PrismaService } from 'src/shared/services/prisma.service'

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

@Injectable()
export class PaymentRepo {
  constructor(private readonly prismaService: PrismaService) {}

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
}
