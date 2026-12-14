import { Inject, Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common'
import { ThrottlerStorage } from '@nestjs/throttler'
import {
  BaseResilientRedisClient,
  DEFAULT_REDIS_COOLDOWN_MS,
  DEFAULT_REDIS_SHUTDOWN_TIMEOUT_MS,
  DEFAULT_REDIS_TIMEOUT_MS,
  ResilientRedisRunner,
} from './resilient-redis.runner'

export type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>

export const REDIS_THROTTLER_STORAGE_OPTIONS = Symbol('REDIS_THROTTLER_STORAGE_OPTIONS')
export const THROTTLER_REDIS_KEY_PREFIX = 'throttle:'

export { DEFAULT_REDIS_TIMEOUT_MS }
export const DEFAULT_COOLDOWN_MS = DEFAULT_REDIS_COOLDOWN_MS
export const DEFAULT_MAX_FALLBACK_KEYS = 10_000
export const DEFAULT_SWEEP_INTERVAL_MS = 30_000
export const REDIS_SHUTDOWN_TIMEOUT_MS = DEFAULT_REDIS_SHUTDOWN_TIMEOUT_MS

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

export interface ThrottlerRedisClient extends BaseResilientRedisClient {
  eval(script: string, numkeys: number, ...args: string[]): Promise<unknown>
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
  private readonly maxFallbackKeys: number
  private readonly sweepIntervalMs: number
  private readonly now: () => number
  private readonly redisRunner: ResilientRedisRunner<ThrottlerRedisClient>

  private sweepTimer?: ReturnType<typeof setInterval>

  constructor(
    @Optional()
    @Inject(REDIS_THROTTLER_STORAGE_OPTIONS)
    options?: RedisThrottlerStorageOptions,
  ) {
    this.maxFallbackKeys = options?.maxFallbackKeys ?? DEFAULT_MAX_FALLBACK_KEYS
    this.sweepIntervalMs = options?.sweepIntervalMs ?? DEFAULT_SWEEP_INTERVAL_MS
    this.now = options?.now ?? (() => Date.now())

    this.redisRunner = new ResilientRedisRunner<ThrottlerRedisClient>({
      label: 'Redis throttler',
      logger: this.logger,
      fallbackDescription: 'in-memory storage',
      recoveredDescription: 'Redis-backed rate limiting',
      redisUrl: options?.redisUrl,
      redisClient: options?.redisClient,
      redisTimeoutMs: options?.redisTimeoutMs,
      cooldownMs: options?.cooldownMs,
      shutdownTimeoutMs: REDIS_SHUTDOWN_TIMEOUT_MS,
      now: this.now,
    })

    this.startSweepTimer()
  }

  private startSweepTimer(): void {
    this.sweepTimer = setInterval(() => {
      this.sweepExpiredFallbackEntries()
    }, this.sweepIntervalMs)
    this.sweepTimer.unref()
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

    return this.redisRunner.execute(
      async (client) => {
        const { hitKey, blockKey } = buildThrottlerRedisKeys(throttlerName, key)
        const rawResult = await client.eval(
          THROTTLE_INCREMENT_LUA,
          2,
          hitKey,
          blockKey,
          String(safeTtl),
          String(safeLimit),
          String(safeBlockDuration),
        )
        return this.parseLuaResult(rawResult)
      },
      () => this.incrementInMemory(mapKey, safeTtl, safeLimit, safeBlockDuration),
    )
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
    await this.redisRunner.destroy()
  }
}
