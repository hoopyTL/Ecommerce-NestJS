import { Logger } from '@nestjs/common'
import { NestExpressApplication } from '@nestjs/platform-express'
import { Test, TestingModule } from '@nestjs/testing'
import Redis, { RedisOptions } from 'ioredis'
import * as request from 'supertest'
import { AppModule } from 'src/app.module'
import { envConfig } from 'src/shared/config/env.config'
import { parseRedisConnectionOptions } from 'src/shared/config/redis.config'
import { RedisThrottlerStorage, THROTTLER_REDIS_KEY_PREFIX } from 'src/shared/services/redis-throttler.storage'

interface ErrorResponseBody {
  statusCode: number
  message: string | string[]
  path: string
  timestamp: string
}

async function deleteThrottleKeys(redis: Redis | null): Promise<void> {
  if (!redis) {
    return
  }

  let cursor = '0'
  do {
    const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', `${THROTTLER_REDIS_KEY_PREFIX}*`, 'COUNT', 200)
    cursor = nextCursor
    if (keys.length > 0) {
      await redis.del(...keys)
    }
  } while (cursor !== '0')
}

describe('Rate Limiter (e2e)', () => {
  const apiPrefix = `/${envConfig.API_PREFIX}`
  let app: NestExpressApplication
  let cleanupRedis: Redis | null = null

  beforeAll(async () => {
    if (envConfig.REDIS_URL) {
      const baseOptions = parseRedisConnectionOptions(envConfig.REDIS_URL, {
        enableOfflineQueue: true,
      }) as RedisOptions
      cleanupRedis = new Redis({
        ...baseOptions,
        maxRetriesPerRequest: 2,
      })
      cleanupRedis.on('error', () => undefined)
      await deleteThrottleKeys(cleanupRedis)
    }

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile()

    app = moduleFixture.createNestApplication<NestExpressApplication>()
    app.set('trust proxy', 1)
    app.setGlobalPrefix(envConfig.API_PREFIX)
    await app.init()
  })

  afterEach(async () => {
    await deleteThrottleKeys(cleanupRedis)
  })

  afterAll(async () => {
    await deleteThrottleKeys(cleanupRedis)
    if (cleanupRedis) {
      try {
        await cleanupRedis.quit()
      } catch {
        cleanupRedis.disconnect(false)
      }
      cleanupRedis = null
    }
    await app.close()
  })

  it('1. runs AppThrottlerGuard before AccessTokenGuard: returns 429 + Retry-After (not 401) for invalid token beyond limit', async () => {
    const clientIp = '198.51.100.11'

    for (let i = 1; i <= 5; i += 1) {
      const res = await request(app.getHttpServer())
        .put(`${apiPrefix}/profile/change-password`)
        .set('X-Forwarded-For', clientIp)
        .set('Authorization', 'Bearer invalid-token')
        .send({})

      expect(res.status).toBe(401)
      expect(res.headers['x-ratelimit-limit']).toBe('5')
      expect(res.headers['x-ratelimit-remaining']).toBe(String(5 - i))
    }

    const throttled = await request(app.getHttpServer())
      .put(`${apiPrefix}/profile/change-password`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', 'Bearer invalid-token')
      .send({})

    expect(throttled.status).toBe(429)
    const body = throttled.body as ErrorResponseBody
    expect(body.statusCode).toBe(429)
    expect(body.message).toBe('Error.TooManyRequests')
    expect(body.path).toBe(`${apiPrefix}/profile/change-password`)

    const retryAfter = Number(throttled.headers['retry-after'])
    expect(Number.isInteger(retryAfter)).toBe(true)
    expect(retryAfter).toBeGreaterThanOrEqual(1)
    expect(retryAfter).toBeLessThanOrEqual(60)
  })

  it('1b. throttles POST /auth/2fa/disable at 5/min before JWT verification', async () => {
    const clientIp = '198.51.100.12'

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app.getHttpServer())
        .post(`${apiPrefix}/auth/2fa/disable`)
        .set('X-Forwarded-For', clientIp)
        .set('Authorization', 'Bearer invalid-token')
        .send({})
      expect(res.status).toBe(401)
    }

    const throttled = await request(app.getHttpServer())
      .post(`${apiPrefix}/auth/2fa/disable`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', 'Bearer invalid-token')
      .send({})

    expect(throttled.status).toBe(429)
    expect((throttled.body as ErrorResponseBody).message).toBe('Error.TooManyRequests')
    expect(Number(throttled.headers['retry-after'])).toBeGreaterThanOrEqual(1)
  })

  it('2. enforces atomic limit under Promise.all concurrency: 10 parallel requests on limit 5 => 5 pass, 5 get 429', async () => {
    const clientIp = '198.51.100.21'

    const responses = await Promise.all(
      Array.from({ length: 10 }, () =>
        request(app.getHttpServer()).post(`${apiPrefix}/auth/otp`).set('X-Forwarded-For', clientIp).send({}),
      ),
    )

    const allowedStatuses = responses.filter((res) => res.status !== 429)
    const throttledResponses = responses.filter((res) => res.status === 429)

    expect(allowedStatuses).toHaveLength(5)
    expect(allowedStatuses.every((res) => res.status === 400)).toBe(true)
    expect(throttledResponses).toHaveLength(5)

    for (const res of throttledResponses) {
      expect((res.body as ErrorResponseBody).message).toBe('Error.TooManyRequests')
      const retryAfter = Number(res.headers['retry-after'])
      expect(retryAfter).toBeGreaterThanOrEqual(1)
      expect(retryAfter).toBeLessThanOrEqual(60)
    }
  })

  it('3. honors @SkipThrottle() on /health, /payment/receiver, /media/static and isolates buckets by X-Forwarded-For with trust proxy = 1', async () => {
    const skipIp = '198.51.100.31'

    // Exceed default global limit (100) on all 3 @SkipThrottle() endpoints
    const healthResponses = await Promise.all(
      Array.from({ length: 105 }, () =>
        request(app.getHttpServer()).get(`${apiPrefix}/health`).set('X-Forwarded-For', skipIp),
      ),
    )
    expect(healthResponses.every((res) => res.status === 200)).toBe(true)
    expect(healthResponses[0]?.headers['x-ratelimit-limit']).toBeUndefined()

    const webhookResponses = await Promise.all(
      Array.from({ length: 105 }, () =>
        request(app.getHttpServer()).post(`${apiPrefix}/payment/receiver`).set('X-Forwarded-For', skipIp).send({}),
      ),
    )
    expect(webhookResponses.every((res) => res.status !== 429)).toBe(true)
    expect(webhookResponses[0]?.headers['x-ratelimit-limit']).toBeUndefined()

    const staticResponses = await Promise.all(
      Array.from({ length: 105 }, () =>
        request(app.getHttpServer())
          .get(`${apiPrefix}/media/static/non-existent-throttle-check.png`)
          .set('X-Forwarded-For', skipIp),
      ),
    )
    expect(staticResponses.every((res) => res.status === 404)).toBe(true)
    expect(staticResponses[0]?.headers['x-ratelimit-limit']).toBeUndefined()

    // Separate buckets per client IP via X-Forwarded-For (trust proxy = 1)
    const ipA = '198.51.100.32'
    const ipB = '198.51.100.33'

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app.getHttpServer())
        .post(`${apiPrefix}/auth/register`)
        .set('X-Forwarded-For', ipA)
        .send({})
      expect(res.status).toBe(400)
    }

    const blockedIpA = await request(app.getHttpServer())
      .post(`${apiPrefix}/auth/register`)
      .set('X-Forwarded-For', ipA)
      .send({})
    expect(blockedIpA.status).toBe(429)

    const allowedIpB = await request(app.getHttpServer())
      .post(`${apiPrefix}/auth/register`)
      .set('X-Forwarded-For', ipB)
      .send({})
    expect(allowedIpB.status).toBe(400)

    // IPv4-mapped IPv6 (::ffff:) shares the exact same bucket as plain IPv4
    const mappedIp = '::ffff:198.51.100.34'
    const plainIp = '198.51.100.34'

    for (let i = 0; i < 5; i += 1) {
      const res = await request(app.getHttpServer())
        .post(`${apiPrefix}/auth/register`)
        .set('X-Forwarded-For', mappedIp)
        .send({})
      expect(res.status).toBe(400)
    }

    const blockedPlainIp = await request(app.getHttpServer())
      .post(`${apiPrefix}/auth/register`)
      .set('X-Forwarded-For', plainIp)
      .send({})
    expect(blockedPlainIp.status).toBe(429)
  })

  it('4. falls back to in-memory counting without 500/503 when Redis is unreachable and closes cleanly', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    let fallbackApp: NestExpressApplication | undefined
    const fallbackStorage = new RedisThrottlerStorage({
      redisUrl: 'redis://127.0.0.1:1',
      redisTimeoutMs: 100,
      cooldownMs: 2_000,
    })

    try {
      const fallbackModule: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(RedisThrottlerStorage)
        .useValue(fallbackStorage)
        .compile()

      fallbackApp = fallbackModule.createNestApplication<NestExpressApplication>()
      fallbackApp.set('trust proxy', 1)
      fallbackApp.setGlobalPrefix(envConfig.API_PREFIX)
      await fallbackApp.init()

      const clientIp = '198.51.100.41'

      for (let i = 0; i < 5; i += 1) {
        const res = await request(fallbackApp.getHttpServer())
          .post(`${apiPrefix}/auth/forgot-password`)
          .set('X-Forwarded-For', clientIp)
          .send({})
        expect(res.status).toBe(400)
      }

      const throttled = await request(fallbackApp.getHttpServer())
        .post(`${apiPrefix}/auth/forgot-password`)
        .set('X-Forwarded-For', clientIp)
        .send({})

      expect(throttled.status).toBe(429)
      expect((throttled.body as ErrorResponseBody).message).toBe('Error.TooManyRequests')
      expect(Number(throttled.headers['retry-after'])).toBeGreaterThanOrEqual(1)

      const throttlerWarns = warnSpy.mock.calls.filter((args) =>
        String(args[0]).includes('Redis throttler unavailable'),
      )
      expect(throttlerWarns).toHaveLength(1)
    } finally {
      warnSpy.mockRestore()
      if (fallbackApp) {
        await fallbackApp.close()
      } else {
        await fallbackStorage.onModuleDestroy()
      }
    }
  })
})
