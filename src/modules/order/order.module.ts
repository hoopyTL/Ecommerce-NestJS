import { Module } from '@nestjs/common'
import { OrderController } from './order.controller'
import { OrderRepo } from './order.repo'
import { OrderService } from './order.service'

@Module({
  controllers: [OrderController],
  providers: [OrderService, OrderRepo],
})
export class OrderModule {}
