import { Module } from '@nestjs/common'
import { PaymentAPIKeyGuard } from 'src/common/guards/payment-api-key.guard'
import { PaymentController } from './payment.controller'
import { PaymentRepo } from './payment.repo'
import { PaymentService } from './payment.service'

@Module({
  controllers: [PaymentController],
  providers: [PaymentRepo, PaymentService, PaymentAPIKeyGuard],
  exports: [PaymentService],
})
export class PaymentModule {}
