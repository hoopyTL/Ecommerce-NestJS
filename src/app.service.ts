import { Injectable, ServiceUnavailableException } from '@nestjs/common'
import Redis, { RedisOptions } from 'ioredis'
import { envConfig } from './shared/config/env.config'
import { parseRedisConnectionOptions } from './shared/config/redis.config'
import { PrismaService } from './shared/services/prisma.service'

export const READINESS_CHECK_TIMEOUT_MS = 2_500
const READINESS_REDIS_QUIT_TIMEOUT_MS = 300

export interface HealthCheckResult {
  status: string
  app: string
  environment: string
  uptime: number
}

export type DependencyHealthStatus = 'up' | 'down' | 'disabled'

export interface DependencyCheckResult {
  status: DependencyHealthStatus
  latencyMs?: number
  reason?: string
}

export interface ReadinessCheckResult {
  status: 'ok' | 'degraded'
  checks: {
    postgres: DependencyCheckResult
    redis: DependencyCheckResult
  }
}

export interface ReadinessCheckOptions {
  redisUrl?: string
  timeoutMs?: number
  pingRedis?: (redisUrl: string, timeoutMs: number) => Promise<void>
}

class ReadinessTimeoutError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReadinessTimeoutError'
  }
}

async function runWithTimeout<T>(operation: () => Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined

  try {
    const operationPromise = operation()
    operationPromise.catch(() => undefined)

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new ReadinessTimeoutError(`${label} timed out after ${timeoutMs}ms`))
      }, timeoutMs)
    })

    return await Promise.race([operationPromise, timeoutPromise])
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId)
    }
  }
}

async function defaultPingRedis(redisUrl: string, timeoutMs: number): Promise<void> {
  const baseOptions = parseRedisConnectionOptions(redisUrl, {
    enableOfflineQueue: false,
  }) as RedisOptions

  const client = new Redis({
    ...baseOptions,
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    connectTimeout: timeoutMs,
    retryStrategy: () => null,
  })
  client.on('error', () => undefined)

  try {
    await client.connect()
    const reply = await client.ping()
    if (reply !== 'PONG') {
      throw new Error('Unexpected Redis PING response')
    }
  } finally {
    try {
      if (client.status === 'ready') {
        await runWithTimeout(() => client.quit(), READINESS_REDIS_QUIT_TIMEOUT_MS, 'Redis readiness quit')
      } else {
        client.disconnect(false)
      }
    } catch {
      client.disconnect(false)
    }
  }
}

@Injectable()
export class AppService {
  constructor(private readonly prismaService: PrismaService) {}

  getHealthCheck(): HealthCheckResult {
    return {
      status: 'ok',
      app: envConfig.APP_NAME,
      environment: envConfig.NODE_ENV,
      uptime: Math.floor(process.uptime()),
    }
  }

  async getReadinessCheck(options?: ReadinessCheckOptions): Promise<ReadinessCheckResult> {
    const timeoutMs = options?.timeoutMs ?? READINESS_CHECK_TIMEOUT_MS
    const redisUrl = options?.redisUrl !== undefined ? options.redisUrl : envConfig.REDIS_URL
    const pingRedis = options?.pingRedis ?? defaultPingRedis

    const postgres = await this.checkPostgres(timeoutMs)
    if (postgres.status !== 'up') {
      throw new ServiceUnavailableException(postgres.reason ?? 'Service not ready: PostgreSQL unavailable')
    }

    const redis = await this.checkRedis(redisUrl, timeoutMs, pingRedis)

    return {
      status: redis.status === 'down' ? 'degraded' : 'ok',
      checks: {
        postgres,
        redis,
      },
    }
  }

  private async checkPostgres(timeoutMs: number): Promise<DependencyCheckResult> {
    const startedAt = Date.now()
    try {
      await runWithTimeout(() => this.prismaService.$queryRaw`SELECT 1`, timeoutMs, 'PostgreSQL readiness check')
      return {
        status: 'up',
        latencyMs: Date.now() - startedAt,
      }
    } catch (error) {
      return {
        status: 'down',
        reason:
          error instanceof ReadinessTimeoutError
            ? 'Service not ready: PostgreSQL check timed out'
            : 'Service not ready: PostgreSQL unavailable',
      }
    }
  }

  private async checkRedis(
    redisUrl: string,
    timeoutMs: number,
    pingRedis: (url: string, timeout: number) => Promise<void>,
  ): Promise<DependencyCheckResult> {
    if (!redisUrl) {
      return { status: 'disabled' }
    }

    const startedAt = Date.now()
    try {
      await runWithTimeout(() => pingRedis(redisUrl, timeoutMs), timeoutMs, 'Redis readiness check')
      return {
        status: 'up',
        latencyMs: Date.now() - startedAt,
      }
    } catch (error) {
      return {
        status: 'down',
        reason: error instanceof ReadinessTimeoutError ? 'Redis ping timed out' : 'Redis unavailable',
      }
    }
  }
}
