import { Inject, Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common'
import { ThrottlerStorage } from '@nestjs/throttler'
import Redis, { RedisOptions } from 'ioredis'
import { envConfig } from 'src/shared/config/env.config'
import { parseRedisConnectionOptions } from 'src/shared/config/redis.config'

export type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>

export const REDIS_THROTTLER_STORAGE_OPTIONS = Symbol('REDIS_THROTTLER_STORAGE_OPTIONS')
export const THROTTLER_REDIS_KEY_PREFIX = 'throttle:'

export const DEFAULT_REDIS_TIMEOUT_MS = 250
export const DEFAULT_COOLDOWN_MS = 2_000
export const DEFAULT_MAX_FALLBACK_KEYS = 10_000
export const DEFAULT_SWEEP_INTERVAL_MS = 30_000
export const REDIS_SHUTDOWN_TIMEOUT_MS = 500

export const THROTTLE_INCREMENT_LUA = `
local hitKey = KEYS[1]
local blockKey = KEYS[2]
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local blockDuration = tonumber(ARGV[3])

local blockPttl = redis.call('PTTL', blockKey)
if blockPttl > 0 then
  local hitPttl = redis.call('PTTL', hitKey)
  if hitPttl < 0 then
    hitPttl = 0
  end
  local currentHits = tonumber(redis.call('GET', hitKey)) or (limit + 1)
  if currentHits <= limit then
    currentHits = limit + 1
  end
  return { currentHits, hitPttl, 1, blockPttl }
end

local totalHits = redis.call('INCR', hitKey)
local hitPttl = redis.call('PTTL', hitKey)
if hitPttl <= 0 then
  redis.call('PEXPIRE', hitKey, ttl)
  hitPttl = ttl
end

local isBlocked = 0
local timeToBlockExpireMs = 0

if totalHits > limit then
  isBlocked = 1
  if blockDuration > 0 then
    redis.call('SET', blockKey, '1', 'PX', blockDuration)
    if blockDuration < hitPttl then
      redis.call('PEXPIRE', hitKey, blockDuration)
      hitPttl = blockDuration
    end
    timeToBlockExpireMs = blockDuration
  else
    timeToBlockExpireMs = hitPttl
  end
end

return { totalHits, hitPttl, isBlocked, timeToBlockExpireMs }
`

export interface ThrottlerRedisClient {
  readonly status: string
  connect(): Promise<void>
  eval(script: string, numkeys: number, ...args: string[]): Promise<unknown>
  quit(): Promise<unknown>
  disconnect(reconnect?: boolean): void
  on(event: string, listener: (...args: unknown[]) => void): unknown
}

export interface RedisThrottlerStorageOptions {
  redisUrl?: string
  redisClient?: ThrottlerRedisClient | null
  redisTimeoutMs?: number
  cooldownMs?: number
  maxFallbackKeys?: number
  sweepIntervalMs?: number
  now?: () => number
}

interface FallbackRecord {
  totalHits: number
  expiresAt: number
  blockExpiresAt: number
}

export function buildThrottlerRedisKeys(throttlerName: string, key: string): { hitKey: string; blockKey: string } {
  const hashTag = `{${throttlerName}:${key}}`
  return {
    hitKey: `${THROTTLER_REDIS_KEY_PREFIX}${hashTag}`,
    blockKey: `${THROTTLER_REDIS_KEY_PREFIX}${hashTag}:blocked`,
  }
}

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage, OnModuleDestroy {
  private readonly logger = new Logger(RedisThrottlerStorage.name)
  private readonly fallbackMap = new Map<string, FallbackRecord>()
  private readonly redisTimeoutMs: number
  private readonly cooldownMs: number
  private readonly maxFallbackKeys: number
  private readonly sweepIntervalMs: number
  private readonly now: () => number

  private redisClient: ThrottlerRedisClient | null = null
  private connectPromise: Promise<void> | null = null
  private sweepTimer?: ReturnType<typeof setInterval>
  private cooldownUntil = 0
  private isInDegradedState = false
  private isProbing = false

  constructor(
    @Optional()
    @Inject(REDIS_THROTTLER_STORAGE_OPTIONS)
    options?: RedisThrottlerStorageOptions,
  ) {
    this.redisTimeoutMs = options?.redisTimeoutMs ?? DEFAULT_REDIS_TIMEOUT_MS
    this.cooldownMs = options?.cooldownMs ?? DEFAULT_COOLDOWN_MS
    this.maxFallbackKeys = options?.maxFallbackKeys ?? DEFAULT_MAX_FALLBACK_KEYS
    this.sweepIntervalMs = options?.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS
    this.now = options?.now ?? (() => Date.now())

    if (options?.redisClient !== undefined) {
      this.redisClient = options.redisClient
    } else {
      const redisUrl = options?.redisUrl !== undefined ? options.redisUrl : envConfig.REDIS_URL
      if (redisUrl) {
        this.redisClient = this.createRedisClient(redisUrl)
      }
    }

    this.startSweepTimer()
  }

  private createRedisClient(redisUrl: string): ThrottlerRedisClient {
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

    return client
  }

  private startSweepTimer(): void {
    this.sweepTimer = setInterval(() => {
      this.sweepExpiredFallbackEntries()
    }, this.sweepIntervalMs)
    this.sweepTimer.unref()
  }

  private async withTimeout<T>(operation: () => Promise<T>, timeoutMs: number): Promise<T> {
    let timeoutId: ReturnType<typeof setTimeout> | undefined

    try {
      const operationPromise = operation()
      operationPromise.catch(() => undefined)

      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
          reject(new Error(`Redis throttler operation timed out after ${timeoutMs}ms`))
        }, timeoutMs)
      })

      return await Promise.race([operationPromise, timeoutPromise])
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId)
      }
    }
  }

  private async ensureRedisConnected(client: ThrottlerRedisClient): Promise<void> {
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

  private parseLuaResult(rawResult: unknown): ThrottlerStorageRecord {
    if (!Array.isArray(rawResult) || rawResult.length < 4) {
      throw new Error('Unexpected Lua script response from Redis throttler')
    }

    const totalHits = Number(rawResult[0])
    const hitPttlMs = Number(rawResult[1])
    const isBlocked = Number(rawResult[2]) === 1
    const blockPttlMs = Number(rawResult[3])

    if (!Number.isFinite(totalHits) || !Number.isFinite(hitPttlMs) || !Number.isFinite(blockPttlMs)) {
      throw new Error('Invalid numeric values returned by Redis throttler Lua script')
    }

    const timeToExpire = Math.max(0, Math.ceil(hitPttlMs / 1000))
    const timeToBlockExpire = isBlocked ? Math.max(1, Math.ceil(blockPttlMs / 1000)) : 0

    return {
      totalHits,
      timeToExpire,
      isBlocked,
      timeToBlockExpire,
    }
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    const safeTtl = Math.max(1, Math.trunc(ttl))
    const safeLimit = Math.max(0, Math.trunc(limit))
    const safeBlockDuration = Math.max(0, Math.trunc(blockDuration))
    const mapKey = `${throttlerName}:${key}`

    const client = this.redisClient
    if (!client) {
      return this.incrementInMemory(mapKey, safeTtl, safeLimit, safeBlockDuration)
    }

    const now = this.now()
    if (this.cooldownUntil > now) {
      return this.incrementInMemory(mapKey, safeTtl, safeLimit, safeBlockDuration)
    }

    const isProbeRequest = this.isInDegradedState
    if (isProbeRequest) {
      if (this.isProbing) {
        return this.incrementInMemory(mapKey, safeTtl, safeLimit, safeBlockDuration)
      }
      this.isProbing = true
    }

    try {
      const { hitKey, blockKey } = buildThrottlerRedisKeys(throttlerName, key)
      const rawResult = await this.withTimeout(async () => {
        await this.ensureRedisConnected(client)
        return client.eval(
          THROTTLE_INCREMENT_LUA,
          2,
          hitKey,
          blockKey,
          String(safeTtl),
          String(safeLimit),
          String(safeBlockDuration),
        )
      }, this.redisTimeoutMs)

      const record = this.parseLuaResult(rawResult)

      if (this.isInDegradedState) {
        this.isInDegradedState = false
        this.cooldownUntil = 0
        this.logger.log('Redis throttler recovered; resumed Redis-backed rate limiting')
      }

      return record
    } catch (error) {
      this.cooldownUntil = this.now() + this.cooldownMs
      if (!this.isInDegradedState) {
        this.isInDegradedState = true
        const reason = error instanceof Error ? error.message : String(error)
        this.logger.warn(
          `Redis throttler unavailable (${reason}); falling back to in-memory storage for ${this.cooldownMs}ms`,
        )
      }

      return this.incrementInMemory(mapKey, safeTtl, safeLimit, safeBlockDuration)
    } finally {
      if (isProbeRequest) {
        this.isProbing = false
      }
    }
  }

  private incrementInMemory(mapKey: string, ttl: number, limit: number, blockDuration: number): ThrottlerStorageRecord {
    const now = this.now()
    let entry = this.fallbackMap.get(mapKey)

    if (entry && entry.blockExpiresAt > now) {
      const hitRemainingMs = Math.max(0, entry.expiresAt - now)
      const blockRemainingMs = entry.blockExpiresAt - now
      return {
        totalHits: Math.max(entry.totalHits, limit + 1),
        timeToExpire: Math.max(0, Math.ceil(hitRemainingMs / 1000)),
        isBlocked: true,
        timeToBlockExpire: Math.max(1, Math.ceil(blockRemainingMs / 1000)),
      }
    }

    const isWindowExpired = !entry || entry.expiresAt <= now
    const isBlockExpired = entry !== undefined && entry.blockExpiresAt > 0 && entry.blockExpiresAt <= now

    if (isWindowExpired || isBlockExpired) {
      if (!this.fallbackMap.has(mapKey) && this.fallbackMap.size >= this.maxFallbackKeys) {
        this.evictFallbackEntries(now)
      }

      entry = {
        totalHits: 0,
        expiresAt: now + ttl,
        blockExpiresAt: 0,
      }
      this.fallbackMap.set(mapKey, entry)
    }

    const activeEntry = entry!
    activeEntry.totalHits += 1
    let hitRemainingMs = Math.max(0, activeEntry.expiresAt - now)

    if (activeEntry.totalHits > limit) {
      let blockRemainingMs: number
      if (blockDuration > 0) {
        activeEntry.blockExpiresAt = now + blockDuration
        if (blockDuration < hitRemainingMs) {
          activeEntry.expiresAt = activeEntry.blockExpiresAt
          hitRemainingMs = blockDuration
        }
        blockRemainingMs = blockDuration
      } else {
        blockRemainingMs = hitRemainingMs
      }

      return {
        totalHits: activeEntry.totalHits,
        timeToExpire: Math.max(0, Math.ceil(hitRemainingMs / 1000)),
        isBlocked: true,
        timeToBlockExpire: Math.max(1, Math.ceil(blockRemainingMs / 1000)),
      }
    }

    return {
      totalHits: activeEntry.totalHits,
      timeToExpire: Math.max(0, Math.ceil(hitRemainingMs / 1000)),
      isBlocked: false,
      timeToBlockExpire: 0,
    }
  }

  private sweepExpiredFallbackEntries(now = this.now()): void {
    for (const [key, entry] of this.fallbackMap) {
      if (entry.expiresAt <= now && entry.blockExpiresAt <= now) {
        this.fallbackMap.delete(key)
      }
    }
  }

  private evictFallbackEntries(now: number): void {
    this.sweepExpiredFallbackEntries(now)

    while (this.fallbackMap.size >= this.maxFallbackKeys) {
      const oldest = this.fallbackMap.keys().next()
      if (oldest.done) {
        break
      }
      this.fallbackMap.delete(oldest.value)
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer)
      this.sweepTimer = undefined
    }

    this.fallbackMap.clear()
    this.connectPromise = null

    const client = this.redisClient
    this.redisClient = null
    if (!client) {
      return
    }

    try {
      if (client.status === 'ready') {
        await this.withTimeout(() => client.quit(), REDIS_SHUTDOWN_TIMEOUT_MS)
      } else {
        client.disconnect(false)
      }
    } catch {
      client.disconnect(false)
    }
  }
}
