import { Processor, WorkerHost } from '@nestjs/bullmq'
import { Logger } from '@nestjs/common'
import { DelayedError, Job } from 'bullmq'
import { envConfig } from 'src/shared/config/env.config'
import { CANCEL_PAYMENT_JOB_NAME, PAYMENT_QUEUE_NAME } from 'src/shared/constants/payment.constant'
import { SharedPaymentRepository } from 'src/shared/repositories/shared-payment.repo'
import { CancelPaymentJobPayload } from './payment.producer'
import { parseRedisConnectionOptions } from 'src/shared/config/redis.config'

@Processor(
  PAYMENT_QUEUE_NAME,
  envConfig.REDIS_URL
    ? { connection: parseRedisConnectionOptions(envConfig.REDIS_URL, { enableOfflineQueue: true }) }
    : {},
)
export class PaymentConsumer extends WorkerHost {
  private readonly logger = new Logger(PaymentConsumer.name)

  constructor(private readonly sharedPaymentRepo: SharedPaymentRepository) {
    super()
  }

  async process(job: Job<CancelPaymentJobPayload>, token?: string): Promise<void> {
    const requestId =
      typeof job.data.requestId === 'string' && job.data.requestId.trim().length > 0
        ? job.data.requestId.trim()
        : undefined
    const logContext = {
      paymentId: job.data.paymentId,
      jobId: job.id,
      ...(requestId ? { requestId } : {}),
    }

    if (job.name !== CANCEL_PAYMENT_JOB_NAME) {
      this.logger.warn({ ...logContext, jobName: job.name }, `Invalid job name: ${job.name}`)
      return
    }

    this.logger.log(logContext, `Processing cancellation job for payment ${job.data.paymentId}`)

    const result = await this.sharedPaymentRepo.cancelExpiredPayment(job.data.paymentId, {
      expireMs: envConfig.PAYMENT_EXPIRE_MS,
    })

    // Payment expired and cancelled
    if (result.status === 'CANCELLED') {
      this.logger.log(
        { ...logContext, cancelledOrderIds: result.cancelledOrderIds },
        `Payment cancelled: ${job.data.paymentId}`,
      )
      return
    }
    // Payment already closed or missing
    if (result.status === 'SKIPPED') {
      this.logger.log({ ...logContext, reason: result.reason }, `Payment skipped: ${job.data.paymentId}`)
      return
    }

    // NOT_EXPIRED: resolve lock ownership
    const lockToken = token ?? job.token
    if (!lockToken) {
      this.logger.warn(logContext, `No lock token for payment: ${job.data.paymentId}`)
      return
    }

    // Calculate safe rescheduling delay
    const delayMs = Math.max(result.remainingMs + 200, 500)
    this.logger.log({ ...logContext, delayMs }, `Rescheduling cancellation job for payment ${job.data.paymentId}`)
    await job.moveToDelayed(Date.now() + delayMs, lockToken)
    throw new DelayedError()
  }
}
