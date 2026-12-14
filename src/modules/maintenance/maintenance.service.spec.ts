import { Logger } from '@nestjs/common'
import { PrismaService } from 'src/shared/services/prisma.service'
import { PaymentService, SweepExpiredPaymentsResult } from '../payment/payment.service'
import {
  AUTH_CLEANUP_BATCH_SIZE,
  AUTH_CLEANUP_MAX_BATCHES,
  EXPIRED_AUTH_CLEANUP_JOB,
  MaintenanceService,
  PAYMENT_EXPIRY_SWEEPER_JOB,
} from './maintenance.service'

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('MaintenanceService', () => {
  let cancelExpiredPaymentsMock: jest.Mock<Promise<SweepExpiredPaymentsResult>, []>
  let executeRawMock: jest.Mock<Promise<number>, [TemplateStringsArray, ...unknown[]]>
  let service: MaintenanceService

  beforeEach(() => {
    cancelExpiredPaymentsMock = jest.fn<Promise<SweepExpiredPaymentsResult>, []>()
    executeRawMock = jest.fn<Promise<number>, [TemplateStringsArray, ...unknown[]]>()

    const paymentService = {
      cancelExpiredPayments: cancelExpiredPaymentsMock,
    } as unknown as PaymentService
    const prismaService = {
      $executeRaw: executeRawMock,
    } as unknown as PrismaService

    service = new MaintenanceService(paymentService, prismaService)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  describe('handlePaymentExpirySweep', () => {
    it('stays quiet when scannedCount === 0', async () => {
      cancelExpiredPaymentsMock.mockResolvedValue({
        scannedCount: 0,
        cancelledCount: 0,
        skippedCount: 0,
      })
      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()

      await service.handlePaymentExpirySweep()

      expect(cancelExpiredPaymentsMock).toHaveBeenCalledTimes(1)
      expect(logSpy).not.toHaveBeenCalled()
    })

    it('emits structured summary log when scannedCount > 0', async () => {
      cancelExpiredPaymentsMock.mockResolvedValue({
        scannedCount: 3,
        cancelledCount: 2,
        skippedCount: 1,
      })
      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()

      await service.handlePaymentExpirySweep()

      expect(logSpy).toHaveBeenCalledTimes(1)
      expect(logSpy).toHaveBeenCalledWith(
        {
          job: PAYMENT_EXPIRY_SWEEPER_JOB,
          scannedCount: 3,
          cancelledCount: 2,
          skippedCount: 1,
        },
        'Expired payments sweep completed',
      )
    })

    it('skips overlapping tick while a previous sweep is still in-flight and resumes after completion', async () => {
      const deferred = createDeferred<SweepExpiredPaymentsResult>()
      cancelExpiredPaymentsMock
        .mockReturnValueOnce(deferred.promise)
        .mockResolvedValueOnce({ scannedCount: 1, cancelledCount: 1, skippedCount: 0 })

      const firstRun = service.handlePaymentExpirySweep()
      // Second tick fires while first tick is still in-flight -> must skip immediately
      await service.handlePaymentExpirySweep()

      expect(cancelExpiredPaymentsMock).toHaveBeenCalledTimes(1)

      deferred.resolve({ scannedCount: 0, cancelledCount: 0, skippedCount: 0 })
      await firstRun

      // Third tick runs normally once mutex is released
      await service.handlePaymentExpirySweep()
      expect(cancelExpiredPaymentsMock).toHaveBeenCalledTimes(2)
    })

    it('logs error and releases mutex in finally so subsequent ticks recover after DB failure', async () => {
      cancelExpiredPaymentsMock
        .mockRejectedValueOnce(new Error('DB connection lost'))
        .mockResolvedValueOnce({ scannedCount: 2, cancelledCount: 2, skippedCount: 0 })

      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation()
      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()

      await expect(service.handlePaymentExpirySweep()).resolves.toBeUndefined()
      expect(errorSpy).toHaveBeenCalledTimes(1)
      expect(errorSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          job: PAYMENT_EXPIRY_SWEEPER_JOB,
        }),
        'Expired payments sweep failed',
      )

      await service.handlePaymentExpirySweep()
      expect(cancelExpiredPaymentsMock).toHaveBeenCalledTimes(2)
      expect(logSpy).toHaveBeenCalledTimes(1)
    })
  })

  describe('handleExpiredAuthCleanup', () => {
    it('stays quiet when 0 expired RefreshToken and VerificationCode rows are deleted', async () => {
      executeRawMock.mockResolvedValueOnce(0).mockResolvedValueOnce(0)
      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()

      await service.handleExpiredAuthCleanup()

      expect(executeRawMock).toHaveBeenCalledTimes(2)
      expect(logSpy).not.toHaveBeenCalled()

      const refreshSql = executeRawMock.mock.calls[0]?.[0].join(' ') ?? ''
      const otpSql = executeRawMock.mock.calls[1]?.[0].join(' ') ?? ''
      expect(refreshSql).toContain('"RefreshToken"')
      expect(refreshSql).toContain("(NOW() AT TIME ZONE 'UTC')")
      expect(otpSql).toContain('"VerificationCode"')
      expect(otpSql).toContain("(NOW() AT TIME ZONE 'UTC')")
    })

    it('deletes expired RefreshToken and VerificationCode in bounded batches and logs totals', async () => {
      executeRawMock
        // RefreshToken batches: 1000, 1000, 250 -> stops
        .mockResolvedValueOnce(AUTH_CLEANUP_BATCH_SIZE)
        .mockResolvedValueOnce(AUTH_CLEANUP_BATCH_SIZE)
        .mockResolvedValueOnce(250)
        // VerificationCode batches: 1000, 40 -> stops
        .mockResolvedValueOnce(AUTH_CLEANUP_BATCH_SIZE)
        .mockResolvedValueOnce(40)

      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()

      await service.handleExpiredAuthCleanup()

      expect(executeRawMock).toHaveBeenCalledTimes(5)
      expect(logSpy).toHaveBeenCalledTimes(1)
      expect(logSpy).toHaveBeenCalledWith(
        {
          job: EXPIRED_AUTH_CLEANUP_JOB,
          deletedRefreshTokens: 2_250,
          deletedVerificationCodes: 1_040,
          totalDeleted: 3_290,
        },
        'Expired auth data cleanup completed',
      )
    })

    it('enforces AUTH_CLEANUP_MAX_BATCHES cap per table when backlog exceeds per-tick limit', async () => {
      executeRawMock.mockResolvedValue(AUTH_CLEANUP_BATCH_SIZE)
      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()

      await service.handleExpiredAuthCleanup()

      expect(executeRawMock).toHaveBeenCalledTimes(AUTH_CLEANUP_MAX_BATCHES * 2)
      expect(logSpy).toHaveBeenCalledWith(
        {
          job: EXPIRED_AUTH_CLEANUP_JOB,
          deletedRefreshTokens: AUTH_CLEANUP_BATCH_SIZE * AUTH_CLEANUP_MAX_BATCHES,
          deletedVerificationCodes: AUTH_CLEANUP_BATCH_SIZE * AUTH_CLEANUP_MAX_BATCHES,
          totalDeleted: AUTH_CLEANUP_BATCH_SIZE * AUTH_CLEANUP_MAX_BATCHES * 2,
        },
        'Expired auth data cleanup completed',
      )
    })

    it('skips overlapping auth cleanup tick independently from payment sweep mutex', async () => {
      const deferred = createDeferred<number>()
      executeRawMock.mockReturnValueOnce(deferred.promise).mockResolvedValueOnce(0)
      cancelExpiredPaymentsMock.mockResolvedValue({
        scannedCount: 0,
        cancelledCount: 0,
        skippedCount: 0,
      })

      const firstAuthCleanup = service.handleExpiredAuthCleanup()
      // Overlapping auth cleanup must skip
      await service.handleExpiredAuthCleanup()
      expect(executeRawMock).toHaveBeenCalledTimes(1)

      // Independent payment sweep MUST NOT be blocked by auth cleanup mutex
      await service.handlePaymentExpirySweep()
      expect(cancelExpiredPaymentsMock).toHaveBeenCalledTimes(1)

      deferred.resolve(0)
      await firstAuthCleanup
    })

    it('logs error and releases mutex in finally so next auth cleanup tick recovers', async () => {
      executeRawMock
        .mockRejectedValueOnce(new Error('deadlock detected'))
        .mockResolvedValueOnce(5)
        .mockResolvedValueOnce(3)

      const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation()
      const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()

      await expect(service.handleExpiredAuthCleanup()).resolves.toBeUndefined()
      expect(errorSpy).toHaveBeenCalledTimes(1)
      expect(errorSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          job: EXPIRED_AUTH_CLEANUP_JOB,
        }),
        'Expired auth data cleanup failed',
      )

      await service.handleExpiredAuthCleanup()
      expect(logSpy).toHaveBeenCalledWith(
        {
          job: EXPIRED_AUTH_CLEANUP_JOB,
          deletedRefreshTokens: 5,
          deletedVerificationCodes: 3,
          totalDeleted: 8,
        },
        'Expired auth data cleanup completed',
      )
    })
  })
})
