import { Module } from '@nestjs/common'
import { PaymentController } from './payment.controller'
import { PaymentRepo } from './payment.repo'
import { PaymentService } from './payment.service'

@Module({
  controllers: [PaymentController],
  providers: [PaymentRepo, PaymentService],
  exports: [PaymentService],
})
export class PaymentModule {}
