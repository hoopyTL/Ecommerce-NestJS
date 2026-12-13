import { Module } from '@nestjs/common'
import { PaymentAPIKeyGuard } from 'src/common/guards/payment-api-key.guard'
import { PaymentController } from './payment.controller'
import { PaymentRepo } from './payment.repo'
import { PaymentService } from './payment.service'
import { PaymentQueueModule } from './payment-queue.module'
import { envConfig } from 'src/shared/config/env.config'
import { PaymentConsumer } from './payment.consumer'
@Module({
  imports: [PaymentQueueModule],
  controllers: [PaymentController],
  providers: [PaymentRepo, PaymentService, PaymentAPIKeyGuard, ...(envConfig.REDIS_URL ? [PaymentConsumer] : [])],
  exports: [PaymentService],
})
export class PaymentModule {}
