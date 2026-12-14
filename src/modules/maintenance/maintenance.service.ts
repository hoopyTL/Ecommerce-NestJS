import { Injectable, Logger } from '@nestjs/common'
import { Cron, CronExpression } from '@nestjs/schedule'
import { PrismaService } from 'src/shared/services/prisma.service'
import { PaymentService } from '../payment/payment.service'

export const PAYMENT_EXPIRY_SWEEPER_JOB = 'payment-expiry-sweeper'
export const EXPIRED_AUTH_CLEANUP_JOB = 'expired-auth-cleanup'
export const AUTH_CLEANUP_BATCH_SIZE = 1_000
export const AUTH_CLEANUP_MAX_BATCHES = 10

@Injectable()
export class MaintenanceService {
  private readonly logger = new Logger(MaintenanceService.name)

  // In-memory mutexes prevent overlapping ticks on a single instance;
  // multi-instance horizontal scaling should upgrade these locks to PostgreSQL pg_try_advisory_lock.
  private isPaymentSweepRunning = false
  private isAuthCleanupRunning = false

  constructor(
    private readonly paymentService: PaymentService,
    private readonly prismaService: PrismaService,
  ) {}

  @Cron('*/5 * * * *', { name: PAYMENT_EXPIRY_SWEEPER_JOB })
  async handlePaymentExpirySweep(): Promise<void> {
    if (this.isPaymentSweepRunning) {
      return
    }
    this.isPaymentSweepRunning = true

    try {
      const result = await this.paymentService.cancelExpiredPayments()
      if (result.scannedCount > 0) {
        this.logger.log(
          {
            job: PAYMENT_EXPIRY_SWEEPER_JOB,
            scannedCount: result.scannedCount,
            cancelledCount: result.cancelledCount,
            skippedCount: result.skippedCount,
          },
          'Expired payments sweep completed',
        )
      }
    } catch (error) {
      this.logger.error(
        {
          job: PAYMENT_EXPIRY_SWEEPER_JOB,
          err: error instanceof Error ? error : new Error(String(error)),
        },
        'Expired payments sweep failed',
      )
    } finally {
      this.isPaymentSweepRunning = false
    }
  }

  @Cron(CronExpression.EVERY_HOUR, { name: EXPIRED_AUTH_CLEANUP_JOB })
  async handleExpiredAuthCleanup(): Promise<void> {
    if (this.isAuthCleanupRunning) {
      return
    }
    this.isAuthCleanupRunning = true

    try {
      const deletedRefreshTokens = await this.deleteInBatches(() => this.deleteExpiredRefreshTokenBatch())
      const deletedVerificationCodes = await this.deleteInBatches(() => this.deleteExpiredVerificationCodeBatch())
      const totalDeleted = deletedRefreshTokens + deletedVerificationCodes

      if (totalDeleted > 0) {
        this.logger.log(
          {
            job: EXPIRED_AUTH_CLEANUP_JOB,
            deletedRefreshTokens,
            deletedVerificationCodes,
            totalDeleted,
          },
          'Expired auth data cleanup completed',
        )
      }
    } catch (error) {
      this.logger.error(
        {
          job: EXPIRED_AUTH_CLEANUP_JOB,
          err: error instanceof Error ? error : new Error(String(error)),
        },
        'Expired auth data cleanup failed',
      )
    } finally {
      this.isAuthCleanupRunning = false
    }
  }

  private async deleteInBatches(deleteBatch: () => Promise<number>): Promise<number> {
    let totalDeleted = 0

    for (let batch = 0; batch < AUTH_CLEANUP_MAX_BATCHES; batch += 1) {
      const deletedCount = await deleteBatch()
      totalDeleted += deletedCount

      if (deletedCount < AUTH_CLEANUP_BATCH_SIZE) {
        break
      }
    }

    return totalDeleted
  }

  private deleteExpiredRefreshTokenBatch(): Promise<number> {
    return this.prismaService.$executeRaw`
      DELETE FROM "RefreshToken"
      WHERE token IN (
        SELECT token
        FROM "RefreshToken"
        WHERE "expiresAt" <= (NOW() AT TIME ZONE 'UTC')
        ORDER BY "expiresAt" ASC
        LIMIT ${AUTH_CLEANUP_BATCH_SIZE}
      )
    `
  }

  private deleteExpiredVerificationCodeBatch(): Promise<number> {
    return this.prismaService.$executeRaw`
      DELETE FROM "VerificationCode"
      WHERE id IN (
        SELECT id
        FROM "VerificationCode"
        WHERE "expiresAt" <= (NOW() AT TIME ZONE 'UTC')
        ORDER BY "expiresAt" ASC
        LIMIT ${AUTH_CLEANUP_BATCH_SIZE}
      )
    `
  }
}
