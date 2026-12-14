import { ServiceUnavailableException } from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'
import { AppController } from './app.controller'
import { AppService } from './app.service'
import { parseCorsOrigins } from './shared/config/env.config'
import { PrismaService } from './shared/services/prisma.service'

describe('AppController & AppService', () => {
  let appController: AppController
  let appService: AppService
  let queryRawMock: jest.Mock

  beforeEach(async () => {
    queryRawMock = jest.fn().mockResolvedValue([{ '?column?': 1 }])

    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        {
          provide: PrismaService,
          useValue: {
            $queryRaw: queryRawMock,
          },
        },
      ],
    }).compile()

    appController = app.get<AppController>(AppController)
    appService = app.get<AppService>(AppService)
  })

  describe('getHealthCheck', () => {
    it('should return health status ok', () => {
      const result = appController.getHealthCheck()
      expect(result.status).toBe('ok')
      expect(typeof result.uptime).toBe('number')
    })
  })

  describe('getReadinessCheck', () => {
    it('returns ok when PostgreSQL and Redis are reachable', async () => {
      const pingRedis = jest.fn().mockResolvedValue(undefined)

      const result = await appService.getReadinessCheck({
        redisUrl: 'redis://localhost:6379',
        pingRedis,
      })

      expect(queryRawMock).toHaveBeenCalledTimes(1)
      expect(pingRedis).toHaveBeenCalledWith('redis://localhost:6379', 2_500)
      expect(result.status).toBe('ok')
      expect(result.checks.postgres.status).toBe('up')
      expect(typeof result.checks.postgres.latencyMs).toBe('number')
      expect(result.checks.redis.status).toBe('up')
      expect(typeof result.checks.redis.latencyMs).toBe('number')
    })

    it('returns ok with redis disabled when REDIS_URL is empty', async () => {
      const pingRedis = jest.fn()

      const result = await appService.getReadinessCheck({
        redisUrl: '',
        pingRedis,
      })

      expect(pingRedis).not.toHaveBeenCalled()
      expect(result.status).toBe('ok')
      expect(result.checks.postgres.status).toBe('up')
      expect(result.checks.redis).toEqual({ status: 'disabled' })
    })

    it('returns degraded (HTTP 200) without leaking secrets when optional Redis ping fails', async () => {
      const pingRedis = jest
        .fn()
        .mockRejectedValue(new Error('connect ECONNREFUSED redis://:supersecret@10.0.0.5:6379'))

      const result = await appService.getReadinessCheck({
        redisUrl: 'redis://:supersecret@10.0.0.5:6379',
        pingRedis,
      })

      expect(result.status).toBe('degraded')
      expect(result.checks.postgres.status).toBe('up')
      expect(result.checks.redis).toEqual({
        status: 'down',
        reason: 'Redis unavailable',
      })
      expect(JSON.stringify(result)).not.toContain('supersecret')
    })

    it('throws ServiceUnavailableException (503) with sanitized reason when PostgreSQL fails', async () => {
      queryRawMock.mockRejectedValueOnce(new Error('postgres://admin:topsecret@db.internal:5432 failed'))

      await expect(
        appService.getReadinessCheck({
          redisUrl: '',
        }),
      ).rejects.toThrow(new ServiceUnavailableException('Service not ready: PostgreSQL unavailable'))
    })

    it('throws ServiceUnavailableException (503) when PostgreSQL readiness check times out', async () => {
      queryRawMock.mockImplementationOnce(() => new Promise(() => undefined))

      await expect(
        appService.getReadinessCheck({
          redisUrl: '',
          timeoutMs: 25,
        }),
      ).rejects.toThrow(new ServiceUnavailableException('Service not ready: PostgreSQL check timed out'))
    })
  })

  describe('parseCorsOrigins', () => {
    it('allows all origins when empty or wildcard is provided', () => {
      expect(parseCorsOrigins('')).toBe(true)
      expect(parseCorsOrigins('   ')).toBe(true)
      expect(parseCorsOrigins('*')).toBe(true)
      expect(parseCorsOrigins('https://shop.example.com, *')).toBe(true)
    })

    it('parses trimmed comma-separated origins', () => {
      expect(parseCorsOrigins('https://shop.vercel.app, http://localhost:3300 , ')).toEqual([
        'https://shop.vercel.app',
        'http://localhost:3300',
      ])
    })
  })
})
