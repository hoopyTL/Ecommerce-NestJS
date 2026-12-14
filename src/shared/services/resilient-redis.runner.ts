import { Logger } from '@nestjs/common'
import Redis, { RedisOptions } from 'ioredis'
import { envConfig } from 'src/shared/config/env.config'
import { parseRedisConnectionOptions } from 'src/shared/config/redis.config'

export const DEFAULT_REDIS_TIMEOUT_MS = 250
export const DEFAULT_REDIS_COOLDOWN_MS = 2_000
export const DEFAULT_REDIS_SHUTDOWN_TIMEOUT_MS = 500

export interface BaseResilientRedisClient {
  readonly status: string
  connect(): Promise<void>
  quit(): Promise<unknown>
  disconnect(reconnect?: boolean): void
  on(event: string, listener: (...args: unknown[]) => void): unknown
}

export interface ResilientRedisRunnerOptions<TClient extends BaseResilientRedisClient = Redis> {
  label: string
  logger: Logger
  fallbackDescription: string
  recoveredDescription: string
  redisUrl?: string
  redisClient?: TClient | null
  redisTimeoutMs?: number
  cooldownMs?: number
  shutdownTimeoutMs?: number
  now?: () => number
}

export class ResilientRedisRunner<TClient extends BaseResilientRedisClient = Redis> {
  private readonly label: string
  private readonly logger: Logger
  private readonly fallbackDescription: string
  private readonly recoveredDescription: string
  private readonly redisTimeoutMs: number
  private readonly cooldownMs: number
  private readonly shutdownTimeoutMs: number
  private readonly now: () => number

  private redisClient: TClient | null = null
  private connectPromise: Promise<void> | null = null
  private cooldownUntil = 0
  private isInDegradedState = false
  private isProbing = false

  constructor(options: ResilientRedisRunnerOptions<TClient>) {
    this.label = options.label
    this.logger = options.logger
    this.fallbackDescription = options.fallbackDescription
    this.recoveredDescription = options.recoveredDescription
    this.redisTimeoutMs = options.redisTimeoutMs ?? DEFAULT_REDIS_TIMEOUT_MS
    this.cooldownMs = options.cooldownMs ?? DEFAULT_REDIS_COOLDOWN_MS
    this.shutdownTimeoutMs = options.shutdownTimeoutMs ?? DEFAULT_REDIS_SHUTDOWN_TIMEOUT_MS
    this.now = options.now ?? (() => Date.now())

    if (options.redisClient !== undefined) {
      this.redisClient = options.redisClient
    } else {
      const redisUrl = options.redisUrl !== undefined ? options.redisUrl : envConfig.REDIS_URL
      if (redisUrl) {
        this.redisClient = this.createRedisClient(redisUrl)
      }
    }
  }

  private createRedisClient(redisUrl: string): TClient {
    const baseOptions = parseRedisConnectionOptions(redisUrl, {
      enableOfflineQueue: false,
    }) as RedisOptions

    const client = new Redis({
      ...baseOptions,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
      connectTimeout: this.redisTimeoutMs,
      retryStrategy: (times: number) => Math.min(times * 200, this.cooldownMs),
    })

    // Prevent Node unhandled 'error' event crashes when Redis restarts or drops mid-flight
    client.on('error', () => undefined)

    return client as unknown as TClient
  }

  private async withTimeout<T>(operation: () => Promise<T>, timeoutMs: number): Promise<T> {
    let timeoutId: ReturnType<typeof setTimeout> | undefined

    try {
      const operationPromise = operation()
      operationPromise.catch(() => undefined)

      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error(`${this.label} operation timed out after ${timeoutMs}ms`))
        }, timeoutMs)
      })

      return await Promise.race([operationPromise, timeoutPromise])
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId)
      }
    }
  }

  private async ensureRedisConnected(client: TClient): Promise<void> {
    if (client.status === 'ready') {
      return
    }

    if (this.connectPromise) {
      await this.connectPromise
      return
    }

    if (client.status === 'wait') {
      const pending = client.connect().finally(() => {
        if (this.connectPromise === pending) {
          this.connectPromise = null
        }
      })
      pending.catch(() => undefined)
      this.connectPromise = pending
      await pending
    }
  }

  async execute<T>(command: (client: TClient) => Promise<T>, fallback: () => T): Promise<T> {
    const client = this.redisClient
    if (!client) {
      return fallback()
    }

    const now = this.now()
    if (this.cooldownUntil > now) {
      return fallback()
    }

    const isProbeRequest = this.isInDegradedState
    if (isProbeRequest) {
      if (this.isProbing) {
        return fallback()
      }
      this.isProbing = true
    }

    try {
      const result = await this.withTimeout(async () => {
        await this.ensureRedisConnected(client)
        return command(client)
      }, this.redisTimeoutMs)

      if (this.isInDegradedState) {
        this.isInDegradedState = false
        this.cooldownUntil = 0
        this.logger.log(`${this.label} recovered; resumed ${this.recoveredDescription}`)
      }

      return result
    } catch (error) {
      this.cooldownUntil = this.now() + this.cooldownMs
      if (!this.isInDegradedState) {
        this.isInDegradedState = true
        const reason = error instanceof Error ? error.message : String(error)
        this.logger.warn(
          `${this.label} unavailable (${reason}); falling back to ${this.fallbackDescription} for ${this.cooldownMs}ms`,
        )
      }

      return fallback()
    } finally {
      if (isProbeRequest) {
        this.isProbing = false
      }
    }
  }

  async destroy(): Promise<void> {
    this.connectPromise = null

    const client = this.redisClient
    this.redisClient = null
    if (!client) {
      return
    }

    try {
      if (client.status === 'ready') {
        await this.withTimeout(() => client.quit(), this.shutdownTimeoutMs)
      } else {
        client.disconnect(false)
      }
    } catch {
      client.disconnect(false)
    }
  }
}
