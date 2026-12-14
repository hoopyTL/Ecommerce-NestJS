import { InjectQueue } from '@nestjs/bullmq'
import { Injectable, Logger, Optional } from '@nestjs/common'
import { Queue } from 'bullmq'
import { envConfig } from 'src/shared/config/env.config'
import {
  CANCEL_PAYMENT_JOB_NAME,
  generateCancelPaymentJobId,
  PAYMENT_QUEUE_NAME,
} from 'src/shared/constants/payment.constant'
import { getCurrentRequestId } from 'src/shared/logger/request-context'

export interface CancelPaymentJobPayload {
  paymentId: number
  requestId?: string
}

export const PRODUCER_TIMEOUT_MS = 2_000

@Injectable()
export class PaymentProducer {
  private readonly logger = new Logger(PaymentProducer.name)

  constructor(
    @Optional()
    @InjectQueue(PAYMENT_QUEUE_NAME)
    private readonly paymentQueue?: Queue<CancelPaymentJobPayload>,
  ) {}

  private async withTimeout<T>(operation: () => Promise<T>): Promise<T> {
    let timeoutId: ReturnType<typeof setTimeout> | undefined

    try {
      const operationPromise = operation()

      operationPromise.catch(() => undefined)

      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error(`Redis operation timed out after ${PRODUCER_TIMEOUT_MS}ms`))
        }, PRODUCER_TIMEOUT_MS)
      })

      return await Promise.race([operationPromise, timeoutPromise])
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId)
      }
    }
  }

  async addCancelPaymentJob(paymentId: number, delayMs?: number, requestId?: string): Promise<void> {
    if (!this.paymentQueue) return
    const effectiveDelayMs = delayMs ?? envConfig.PAYMENT_EXPIRE_MS
    const jobId = generateCancelPaymentJobId(paymentId)
    const rawRequestId = requestId ?? getCurrentRequestId()
    const activeRequestId =
      typeof rawRequestId === 'string' && rawRequestId.trim().length > 0 ? rawRequestId.trim() : undefined
    const payload: CancelPaymentJobPayload = activeRequestId ? { paymentId, requestId: activeRequestId } : { paymentId }

    try {
      await this.withTimeout(() =>
        this.paymentQueue!.add(CANCEL_PAYMENT_JOB_NAME, payload, {
          delay: effectiveDelayMs,
          jobId,
          attempts: 3,
          backoff: { type: 'exponential', delay: 5_000 },
          removeOnComplete: true,
          removeOnFail: 100,
        }),
      )
    } catch (error) {
      this.logger.error(
        {
          paymentId,
          jobId,
          ...(activeRequestId ? { requestId: activeRequestId } : {}),
          err: error instanceof Error ? error : new Error(String(error)),
        },
        `Failed to add cancellation job for payment ${paymentId}`,
      )
    }
  }

  async removeCancelPaymentJob(paymentId: number): Promise<void> {
    if (!this.paymentQueue) return

    const jobId = generateCancelPaymentJobId(paymentId)
    const activeRequestId = getCurrentRequestId()
    try {
      const removed = await this.withTimeout(() => this.paymentQueue!.remove(jobId))
      if (removed === 0) {
        this.logger.warn(
          {
            paymentId,
            jobId,
            ...(activeRequestId ? { requestId: activeRequestId } : {}),
          },
          `Could not remove locked job ${jobId}`,
        )
      }
    } catch (error) {
      this.logger.error(
        {
          paymentId,
          jobId,
          ...(activeRequestId ? { requestId: activeRequestId } : {}),
          err: error instanceof Error ? error : new Error(String(error)),
        },
        `Failed to remove cancellation job for payment ${paymentId}`,
      )
    }
  }
}
