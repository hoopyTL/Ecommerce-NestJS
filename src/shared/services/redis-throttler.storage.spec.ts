import { Logger } from '@nestjs/common'
import {
  buildThrottlerRedisKeys,
  RedisThrottlerStorage,
  THROTTLE_INCREMENT_LUA,
  ThrottlerRedisClient,
} from './redis-throttler.storage'

interface MockRedisClient extends ThrottlerRedisClient {
  status: string
  connect: jest.Mock<Promise<void>, []>
  eval: jest.Mock<Promise<unknown>, [string, number, ...string[]]>
  quit: jest.Mock<Promise<unknown>, []>
  disconnect: jest.Mock<void, [boolean?]>
  on: jest.Mock<unknown, [string, (...args: unknown[]) => void]>
}

function createMockRedisClient(status = 'ready'): MockRedisClient {
  return {
    status,
    connect: jest.fn<Promise<void>, []>().mockResolvedValue(undefined),
    eval: jest.fn<Promise<unknown>, [string, number, ...string[]]>(),
    quit: jest.fn<Promise<unknown>, []>().mockResolvedValue('OK'),
    disconnect: jest.fn<void, [boolean?]>(),
    on: jest.fn<unknown, [string, (...args: unknown[]) => void]>(),
  }
}

describe('RedisThrottlerStorage', () => {
  let warnSpy: jest.SpyInstance
  let logSpy: jest.SpyInstance

  beforeEach(() => {
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  describe('Redis atomic Lua path', () => {
    it('executes atomic Lua script with prefixed cluster-safe keys and converts ms to seconds', async () => {
      const mockRedis = createMockRedisClient('ready')
      mockRedis.eval.mockResolvedValueOnce([3, 59_100, 0, 0]).mockResolvedValueOnce([6, 58_400, 1, 60_000])

      const storage = new RedisThrottlerStorage({ redisClient: mockRedis })

      try {
        const first = await storage.increment('abc123', 60_000, 5, 60_000, 'default')
        const expectedKeys = buildThrottlerRedisKeys('default', 'abc123')

        expect(mockRedis.eval).toHaveBeenCalledWith(
          THROTTLE_INCREMENT_LUA,
          2,
          expectedKeys.hitKey,
          expectedKeys.blockKey,
          '60000',
          '5',
          '60000',
        )
        expect(expectedKeys.hitKey).toBe('throttle:{default:abc123}')
        expect(expectedKeys.blockKey).toBe('throttle:{default:abc123}:blocked')
        expect(first).toEqual({
          totalHits: 3,
          timeToExpire: 60,
          isBlocked: false,
          timeToBlockExpire: 0,
        })

        const blocked = await storage.increment('abc123', 60_000, 5, 60_000, 'default')
        expect(blocked).toEqual({
          totalHits: 6,
          timeToExpire: 59,
          isBlocked: true,
          timeToBlockExpire: 60,
        })
      } finally {
        await storage.onModuleDestroy()
      }
    })

    it('connects lazily only once across concurrent requests when client starts in wait state', async () => {
      const mockRedis = createMockRedisClient('wait')
      mockRedis.connect.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10))
        mockRedis.status = 'ready'
      })
      mockRedis.eval.mockResolvedValue([1, 60_000, 0, 0])

      const storage = new RedisThrottlerStorage({ redisClient: mockRedis, redisTimeoutMs: 250 })

      try {
        await Promise.all([
          storage.increment('k1', 60_000, 5, 60_000, 'default'),
          storage.increment('k1', 60_000, 5, 60_000, 'default'),
          storage.increment('k1', 60_000, 5, 60_000, 'default'),
        ])

        expect(mockRedis.connect).toHaveBeenCalledTimes(1)
        expect(mockRedis.eval).toHaveBeenCalledTimes(3)
      } finally {
        await storage.onModuleDestroy()
      }
    })
  })

  describe('In-Memory mode (empty REDIS_URL)', () => {
    it('counts hits, enforces limit/blockDuration, and resets after expiry', async () => {
      let currentNow = 10_000
      const storage = new RedisThrottlerStorage({
        redisUrl: '',
        now: () => currentNow,
      })

      try {
        const hit1 = await storage.increment('ip-1', 60_000, 2, 30_000, 'default')
        expect(hit1).toEqual({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 })

        currentNow += 5_000
        const hit2 = await storage.increment('ip-1', 60_000, 2, 30_000, 'default')
        expect(hit2).toEqual({ totalHits: 2, timeToExpire: 55, isBlocked: false, timeToBlockExpire: 0 })

        const hit3 = await storage.increment('ip-1', 60_000, 2, 30_000, 'default')
        expect(hit3).toEqual({ totalHits: 3, timeToExpire: 30, isBlocked: true, timeToBlockExpire: 30 })

        currentNow += 10_000
        const stillBlocked = await storage.increment('ip-1', 60_000, 2, 30_000, 'default')
        expect(stillBlocked).toEqual({ totalHits: 3, timeToExpire: 20, isBlocked: true, timeToBlockExpire: 20 })

        currentNow += 25_000
        const afterBlock = await storage.increment('ip-1', 60_000, 2, 30_000, 'default')
        expect(afterBlock).toEqual({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 })
      } finally {
        await storage.onModuleDestroy()
      }
    })

    it('evicts expired entries first and then oldest entry when reaching maxFallbackKeys', async () => {
      let currentNow = 1_000
      const storage = new RedisThrottlerStorage({
        redisUrl: '',
        maxFallbackKeys: 2,
        now: () => currentNow,
      })

      try {
        await storage.increment('k1', 1_000, 5, 1_000, 'default')
        await storage.increment('k2', 10_000, 5, 10_000, 'default')

        // k1 expires, k2 stays alive; adding k3 should sweep k1 and preserve k2
        currentNow += 2_000
        await storage.increment('k3', 10_000, 5, 10_000, 'default')

        const k2SecondHit = await storage.increment('k2', 10_000, 5, 10_000, 'default')
        expect(k2SecondHit.totalHits).toBe(2)

        // Both k2 and k3 are live (size = 2); adding k4 must evict oldest live key (k2)
        await storage.increment('k4', 10_000, 5, 10_000, 'default')

        const k2Reset = await storage.increment('k2', 10_000, 5, 10_000, 'default')
        expect(k2Reset.totalHits).toBe(1)
      } finally {
        await storage.onModuleDestroy()
      }
    })
  })

  describe('Timeout, error fallback, cooldown, single-flight probe and recovery', () => {
    it('falls back to in-memory on Redis error, logs once during cooldown, and recovers on probe', async () => {
      let currentNow = 100_000
      const mockRedis = createMockRedisClient('ready')
      mockRedis.eval.mockRejectedValueOnce(new Error('ECONNRESET'))

      const storage = new RedisThrottlerStorage({
        redisClient: mockRedis,
        cooldownMs: 2_000,
        now: () => currentNow,
      })

      try {
        // First failure triggers fallback + exactly 1 warn
        const r1 = await storage.increment('user-a', 60_000, 2, 60_000, 'default')
        expect(r1.totalHits).toBe(1)
        expect(r1.isBlocked).toBe(false)
        expect(mockRedis.eval).toHaveBeenCalledTimes(1)
        expect(warnSpy).toHaveBeenCalledTimes(1)

        // Inside 2_000ms cooldown: Redis is NOT called and no additional warn is logged
        currentNow += 500
        const r2 = await storage.increment('user-a', 60_000, 2, 60_000, 'default')
        const r3 = await storage.increment('user-a', 60_000, 2, 60_000, 'default')
        expect(r2.totalHits).toBe(2)
        expect(r2.isBlocked).toBe(false)
        expect(r3.totalHits).toBe(3)
        expect(r3.isBlocked).toBe(true)
        expect(mockRedis.eval).toHaveBeenCalledTimes(1)
        expect(warnSpy).toHaveBeenCalledTimes(1)

        // After cooldown expires: single-flight probe succeeds and recovers Redis mode
        currentNow += 2_000
        mockRedis.eval.mockResolvedValueOnce([1, 60_000, 0, 0])
        const recovered = await storage.increment('user-a', 60_000, 2, 60_000, 'default')
        expect(recovered).toEqual({
          totalHits: 1,
          timeToExpire: 60,
          isBlocked: false,
          timeToBlockExpire: 0,
        })
        expect(mockRedis.eval).toHaveBeenCalledTimes(2)
        expect(logSpy).toHaveBeenCalledTimes(1)

        // Next failure wave logs 1 fresh warning again
        mockRedis.eval.mockRejectedValueOnce(new Error('ETIMEDOUT'))
        await storage.increment('user-a', 60_000, 2, 60_000, 'default')
        expect(warnSpy).toHaveBeenCalledTimes(2)
      } finally {
        await storage.onModuleDestroy()
      }
    })

    it('falls back to in-memory when Redis eval exceeds timeout', async () => {
      let slowTimer: ReturnType<typeof setTimeout> | undefined
      const mockRedis = createMockRedisClient('ready')
      mockRedis.eval.mockImplementation(
        () =>
          new Promise((resolve) => {
            slowTimer = setTimeout(() => resolve([1, 60_000, 0, 0]), 500)
            slowTimer.unref()
          }),
      )

      const storage = new RedisThrottlerStorage({
        redisClient: mockRedis,
        redisTimeoutMs: 30,
        cooldownMs: 2_000,
      })

      try {
        const result = await storage.increment('slow-key', 60_000, 5, 60_000, 'default')
        expect(result).toEqual({
          totalHits: 1,
          timeToExpire: 60,
          isBlocked: false,
          timeToBlockExpire: 0,
        })
        expect(warnSpy).toHaveBeenCalledTimes(1)
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('timed out'))
      } finally {
        if (slowTimer) {
          clearTimeout(slowTimer)
        }
        await storage.onModuleDestroy()
      }
    })

    it('allows only a single probe request to hit Redis concurrently after cooldown expires', async () => {
      let currentNow = 50_000
      const mockRedis = createMockRedisClient('ready')
      mockRedis.eval.mockRejectedValueOnce(new Error('Redis down'))

      const storage = new RedisThrottlerStorage({
        redisClient: mockRedis,
        cooldownMs: 2_000,
        redisTimeoutMs: 250,
        now: () => currentNow,
      })

      try {
        await storage.increment('probe-key', 60_000, 5, 60_000, 'default')
        expect(mockRedis.eval).toHaveBeenCalledTimes(1)

        // Advance past cooldown and send 5 concurrent requests while probe is in flight
        currentNow += 2_500
        let resolveProbe: ((value: unknown) => void) | undefined
        mockRedis.eval.mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              resolveProbe = resolve
            }),
        )

        const pending = [
          storage.increment('probe-key', 60_000, 5, 60_000, 'default'),
          storage.increment('probe-key', 60_000, 5, 60_000, 'default'),
          storage.increment('probe-key', 60_000, 5, 60_000, 'default'),
          storage.increment('probe-key', 60_000, 5, 60_000, 'default'),
          storage.increment('probe-key', 60_000, 5, 60_000, 'default'),
        ]

        // Let the single probe request advance past ensureRedisConnected into client.eval
        await new Promise((resolve) => setImmediate(resolve))

        // Only 1 additional eval call should be in flight (single-flight probe)
        expect(mockRedis.eval).toHaveBeenCalledTimes(2)
        expect(resolveProbe).toBeDefined()
        resolveProbe!([1, 60_000, 0, 0])

        const results = await Promise.all(pending)
        expect(results).toHaveLength(5)
        expect(mockRedis.eval).toHaveBeenCalledTimes(2)
      } finally {
        await storage.onModuleDestroy()
      }
    })
  })

  describe('onModuleDestroy cleanup', () => {
    it('clears sweep timer and calls quit() when Redis client is ready', async () => {
      const clearIntervalSpy = jest.spyOn(global, 'clearInterval')
      const mockRedis = createMockRedisClient('ready')
      const storage = new RedisThrottlerStorage({ redisClient: mockRedis })

      await storage.onModuleDestroy()

      expect(clearIntervalSpy).toHaveBeenCalledTimes(1)
      expect(mockRedis.quit).toHaveBeenCalledTimes(1)
      expect(mockRedis.disconnect).not.toHaveBeenCalled()
    })

    it('falls back to disconnect(false) when quit() fails or client is not ready', async () => {
      const readyFailingClient = createMockRedisClient('ready')
      readyFailingClient.quit.mockRejectedValueOnce(new Error('Connection closed'))
      const storage1 = new RedisThrottlerStorage({ redisClient: readyFailingClient })
      await storage1.onModuleDestroy()
      expect(readyFailingClient.disconnect).toHaveBeenCalledWith(false)

      const reconnectingClient = createMockRedisClient('reconnecting')
      const storage2 = new RedisThrottlerStorage({ redisClient: reconnectingClient })
      await storage2.onModuleDestroy()
      expect(reconnectingClient.quit).not.toHaveBeenCalled()
      expect(reconnectingClient.disconnect).toHaveBeenCalledWith(false)
    })
  })
})
