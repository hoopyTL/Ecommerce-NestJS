import { Module } from '@nestjs/common'
import { ManageOrderController } from './manage-order.controller'
import { ManageOrderService } from './manage-order.service'
import { OrderController } from './order.controller'
import { OrderRepo } from './order.repo'
import { OrderService } from './order.service'
import { PaymentQueueModule } from '../payment/payment-queue.module'

@Module({
  imports: [PaymentQueueModule],
  controllers: [OrderController, ManageOrderController],
  providers: [OrderService, ManageOrderService, OrderRepo],
})
export class OrderModule {}
