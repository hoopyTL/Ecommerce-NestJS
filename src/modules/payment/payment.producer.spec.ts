import { Logger } from '@nestjs/common'
import { Queue } from 'bullmq'
import { envConfig } from 'src/shared/config/env.config'
import { CANCEL_PAYMENT_JOB_NAME } from 'src/shared/constants/payment.constant'
import { runWithRequestId } from 'src/shared/logger/request-context'
import { CancelPaymentJobPayload, PaymentProducer, PRODUCER_TIMEOUT_MS } from './payment.producer'

describe('PaymentProducer', () => {
  let addMock: jest.Mock
  let removeMock: jest.Mock
  let queueMock: Queue<CancelPaymentJobPayload>

  beforeEach(() => {
    addMock = jest.fn().mockResolvedValue(undefined)
    removeMock = jest.fn().mockResolvedValue(1)
    queueMock = {
      add: addMock,
      remove: removeMock,
    } as unknown as Queue<CancelPaymentJobPayload>
  })

  afterEach(() => {
    jest.useRealTimers()
    jest.restoreAllMocks()
  })

  describe('addCancelPaymentJob', () => {
    it('enqueues delayed job with deterministic jobId, dynamic envConfig.PAYMENT_EXPIRE_MS, and retry options', async () => {
      const producer = new PaymentProducer(queueMock)
      const originalExpireMs = envConfig.PAYMENT_EXPIRE_MS
      try {
        envConfig.PAYMENT_EXPIRE_MS = 123_456
        await producer.addCancelPaymentJob(50)

        expect(addMock).toHaveBeenCalledWith(
          CANCEL_PAYMENT_JOB_NAME,
          { paymentId: 50 },
          {
            delay: 123_456,
            jobId: 'paymentId-50',
            attempts: 3,
            backoff: { type: 'exponential', delay: 5_000 },
            removeOnComplete: true,
            removeOnFail: 100,
          },
        )
      } finally {
        envConfig.PAYMENT_EXPIRE_MS = originalExpireMs
      }
    })

    it('uses explicit delayMs override when provided', async () => {
      const producer = new PaymentProducer(queueMock)
      await producer.addCancelPaymentJob(77, 300)

      expect(addMock).toHaveBeenCalledWith(
        CANCEL_PAYMENT_JOB_NAME,
        { paymentId: 77 },
        expect.objectContaining({
          delay: 300,
          jobId: 'paymentId-77',
        }),
      )
    })

    it('is best-effort and does not throw when Redis rejects', async () => {
      addMock.mockRejectedValue(new Error('Connection is closed'))
      const producer = new PaymentProducer(queueMock)

      await expect(producer.addCancelPaymentJob(50)).resolves.toBeUndefined()
    })

    it('times out after PRODUCER_TIMEOUT_MS without throwing or emitting UnhandledPromiseRejection on late rejection', async () => {
      jest.useFakeTimers()
      const unhandledRejections: unknown[] = []
      const listener = (reason: unknown) => {
        unhandledRejections.push(reason)
      }
      process.on('unhandledRejection', listener)

      let rejectLate!: (error: Error) => void
      const hangingPromise = new Promise<void>((_resolve, reject) => {
        rejectLate = reject
      })
      addMock.mockReturnValue(hangingPromise)

      const producer = new PaymentProducer(queueMock)
      try {
        const callPromise = producer.addCancelPaymentJob(99)
        await jest.advanceTimersByTimeAsync(PRODUCER_TIMEOUT_MS + 10)
        await expect(callPromise).resolves.toBeUndefined()

        // Reject the abandoned promise after timeout has already won the race
        rejectLate(new Error('Late Redis disconnect'))
        await Promise.resolve()
        await Promise.resolve()

        expect(unhandledRejections).toHaveLength(0)
      } finally {
        process.off('unhandledRejection', listener)
      }
    })

    it('is a safe no-op when queue is disabled (REDIS_URL empty)', async () => {
      const producer = new PaymentProducer(undefined)
      await expect(producer.addCancelPaymentJob(50)).resolves.toBeUndefined()
    })

    it('propagates active AsyncLocalStorage requestId into job payload', async () => {
      const producer = new PaymentProducer(queueMock)

      await runWithRequestId('req-checkout-50', () => producer.addCancelPaymentJob(50, 300))

      expect(addMock).toHaveBeenCalledWith(
        CANCEL_PAYMENT_JOB_NAME,
        { paymentId: 50, requestId: 'req-checkout-50' },
        expect.objectContaining({
          delay: 300,
          jobId: 'paymentId-50',
        }),
      )
    })

    it('logs structured paymentId, jobId, and requestId when add fails', async () => {
      addMock.mockRejectedValue(new Error('Redis down'))
      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation()
      const producer = new PaymentProducer(queueMock)

      await runWithRequestId('req-err-55', () => producer.addCancelPaymentJob(55))

      expect(errorSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          paymentId: 55,
          jobId: 'paymentId-55',
          requestId: 'req-err-55',
        }),
        expect.stringContaining('55'),
      )
    })
  })

  describe('removeCancelPaymentJob', () => {
    it('removes delayed job atomically by deterministic jobId via queue.remove (single round-trip)', async () => {
      const producer = new PaymentProducer(queueMock)
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation()

      await producer.removeCancelPaymentJob(50)

      expect(removeMock).toHaveBeenCalledTimes(1)
      expect(removeMock).toHaveBeenCalledWith('paymentId-50')
      expect(warnSpy).not.toHaveBeenCalled()
    })

    it('only warns (never throws) when queue.remove returns 0 because the job is locked by an active Worker', async () => {
      removeMock.mockResolvedValue(0)
      const producer = new PaymentProducer(queueMock)
      const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation()

      await expect(producer.removeCancelPaymentJob(50)).resolves.toBeUndefined()
      expect(warnSpy).toHaveBeenCalledTimes(1)
    })

    it('swallows error when Redis fails during remove', async () => {
      removeMock.mockRejectedValue(new Error('Connection is closed'))
      const producer = new PaymentProducer(queueMock)

      await expect(producer.removeCancelPaymentJob(50)).resolves.toBeUndefined()
    })

    it('is a safe no-op when queue is disabled (REDIS_URL empty)', async () => {
      const producer = new PaymentProducer(undefined)
      await expect(producer.removeCancelPaymentJob(50)).resolves.toBeUndefined()
    })
  })
})
