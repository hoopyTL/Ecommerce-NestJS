import { Module } from '@nestjs/common'
import { BullModule } from '@nestjs/bullmq'
import { envConfig } from 'src/shared/config/env.config'
import { PAYMENT_QUEUE_NAME } from 'src/shared/constants/payment.constant'
import { parseRedisConnectionOptions } from 'src/shared/config/redis.config'
import { PaymentProducer } from './payment.producer'

@Module({
  imports: [
    ...(envConfig.REDIS_URL
      ? [
          BullModule.registerQueue({
            name: PAYMENT_QUEUE_NAME,
            connection: parseRedisConnectionOptions(envConfig.REDIS_URL, {
              enableOfflineQueue: false,
            }),
          }),
        ]
      : []),
  ],
  providers: [PaymentProducer],
  exports: [PaymentProducer],
})
export class PaymentQueueModule {}
