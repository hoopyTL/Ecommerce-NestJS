import { Logger } from '@nestjs/common'
import { DelayedError, Job } from 'bullmq'
import { envConfig } from 'src/shared/config/env.config'
import { CANCEL_PAYMENT_JOB_NAME } from 'src/shared/constants/payment.constant'
import { SharedPaymentRepository } from 'src/shared/repositories/shared-payment.repo'
import { PaymentConsumer } from './payment.consumer'
import { CancelPaymentJobPayload } from './payment.producer'

describe('PaymentConsumer', () => {
  let cancelExpiredPaymentMock: jest.Mock
  let sharedPaymentRepo: SharedPaymentRepository
  let consumer: PaymentConsumer

  beforeEach(() => {
    cancelExpiredPaymentMock = jest.fn()
    sharedPaymentRepo = {
      cancelExpiredPayment: cancelExpiredPaymentMock,
    } as unknown as SharedPaymentRepository
    consumer = new PaymentConsumer(sharedPaymentRepo)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  const createMockJob = (overrides: {
    name?: string
    paymentId?: number
    requestId?: string
    token?: string
    moveToDelayed?: jest.Mock
  }) => {
    const moveToDelayed = overrides.moveToDelayed ?? jest.fn().mockResolvedValue(undefined)
    const job = {
      id: `paymentId-${overrides.paymentId ?? 10}`,
      name: overrides.name ?? CANCEL_PAYMENT_JOB_NAME,
      data: {
        paymentId: overrides.paymentId ?? 10,
        ...(overrides.requestId !== undefined ? { requestId: overrides.requestId } : {}),
      },
      token: overrides.token,
      moveToDelayed,
    } as unknown as Job<CancelPaymentJobPayload>
    return { job, moveToDelayed }
  }

  it('ignores unknown job names without calling SharedPaymentRepository', async () => {
    const { job } = createMockJob({ name: 'other-job' })

    await expect(consumer.process(job, 'lock-1')).resolves.toBeUndefined()
    expect(cancelExpiredPaymentMock).not.toHaveBeenCalled()
  })

  it('cancels expired payment at exact expiresAt boundary reading envConfig.PAYMENT_EXPIRE_MS dynamically', async () => {
    const originalExpireMs = envConfig.PAYMENT_EXPIRE_MS
    cancelExpiredPaymentMock.mockResolvedValue({
      status: 'CANCELLED',
      paymentId: 42,
      cancelledOrderIds: [101, 102],
    })
    const { job, moveToDelayed } = createMockJob({ paymentId: 42 })

    try {
      envConfig.PAYMENT_EXPIRE_MS = 45_000
      await expect(consumer.process(job, 'lock-42')).resolves.toBeUndefined()

      expect(cancelExpiredPaymentMock).toHaveBeenCalledWith(42, { expireMs: 45_000 })
      expect(moveToDelayed).not.toHaveBeenCalled()
    } finally {
      envConfig.PAYMENT_EXPIRE_MS = originalExpireMs
    }
  })

  it('handles SKIPPED (NOT_PENDING / NOT_FOUND) idempotently without rescheduling', async () => {
    cancelExpiredPaymentMock.mockResolvedValue({
      status: 'SKIPPED',
      reason: 'NOT_PENDING',
    })
    const { job, moveToDelayed } = createMockJob({ paymentId: 42 })

    await expect(consumer.process(job, 'lock-42')).resolves.toBeUndefined()
    expect(moveToDelayed).not.toHaveBeenCalled()
  })

  it('reschedules NOT_EXPIRED at boundary expiresAt - 1ms with anti-spin floor >= 500ms and throws DelayedError', async () => {
    cancelExpiredPaymentMock.mockResolvedValue({
      status: 'NOT_EXPIRED',
      paymentId: 42,
      expiresAt: new Date(Date.now() + 1),
      remainingMs: 1,
    })
    const { job, moveToDelayed } = createMockJob({ paymentId: 42 })
    const before = Date.now()

    await expect(consumer.process(job, 'lock-token-arg')).rejects.toThrow(DelayedError)

    expect(moveToDelayed).toHaveBeenCalledTimes(1)
    const [timestamp, lockToken] = moveToDelayed.mock.calls[0] as [number, string]
    expect(lockToken).toBe('lock-token-arg')
    expect(timestamp).toBeGreaterThanOrEqual(before + 500)
  })

  it('falls back to job.token and adds +200ms skew buffer when remainingMs + 200 exceeds 500ms', async () => {
    cancelExpiredPaymentMock.mockResolvedValue({
      status: 'NOT_EXPIRED',
      paymentId: 55,
      expiresAt: new Date(Date.now() + 1_200),
      remainingMs: 1_200,
    })
    const { job, moveToDelayed } = createMockJob({ paymentId: 55, token: 'job-fallback-token' })
    const before = Date.now()

    await expect(consumer.process(job, undefined)).rejects.toThrow(DelayedError)

    expect(moveToDelayed).toHaveBeenCalledTimes(1)
    const [timestamp, lockToken] = moveToDelayed.mock.calls[0] as [number, string]
    expect(lockToken).toBe('job-fallback-token')
    expect(timestamp).toBeGreaterThanOrEqual(before + 1_400)
  })

  it('guards safely without crashing when NOT_EXPIRED occurs with no lockToken available', async () => {
    cancelExpiredPaymentMock.mockResolvedValue({
      status: 'NOT_EXPIRED',
      paymentId: 66,
      expiresAt: new Date(Date.now() + 1_000),
      remainingMs: 1_000,
    })
    const { job, moveToDelayed } = createMockJob({ paymentId: 66, token: undefined })

    await expect(consumer.process(job, undefined)).resolves.toBeUndefined()
    expect(moveToDelayed).not.toHaveBeenCalled()
  })

  it('emits structured logs including requestId from job.data on start and completion', async () => {
    cancelExpiredPaymentMock.mockResolvedValue({
      status: 'CANCELLED',
      paymentId: 88,
      cancelledOrderIds: [201],
    })
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()
    const { job } = createMockJob({ paymentId: 88, requestId: 'req-trace-88' })

    await consumer.process(job, 'lock-88')

    expect(logSpy).toHaveBeenCalledWith(
      { paymentId: 88, jobId: 'paymentId-88', requestId: 'req-trace-88' },
      expect.stringContaining('88'),
    )
    expect(logSpy).toHaveBeenCalledWith(
      { paymentId: 88, jobId: 'paymentId-88', requestId: 'req-trace-88', cancelledOrderIds: [201] },
      expect.stringContaining('88'),
    )
  })

  it('omits requestId key in structured logs when job.data.requestId is absent', async () => {
    cancelExpiredPaymentMock.mockResolvedValue({
      status: 'SKIPPED',
      reason: 'NOT_PENDING',
    })
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()
    const { job } = createMockJob({ paymentId: 89 })

    await consumer.process(job, 'lock-89')

    const startPayload = logSpy.mock.calls[0]?.[0] as Record<string, unknown>
    expect(startPayload).toEqual({ paymentId: 89, jobId: 'paymentId-89' })
    expect('requestId' in startPayload).toBe(false)
  })
})
