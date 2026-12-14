import { Logger } from '@nestjs/common'
import { HTTPMethod } from 'src/shared/constants/http-method.constant'
import {
  buildRbacRoleCacheKey,
  buildRbacUserCacheKey,
  DEFAULT_RBAC_ROLE_TTL_SECONDS,
  DEFAULT_RBAC_USER_TTL_SECONDS,
  formatRbacRouteKey,
  RbacCacheRedisClient,
  RbacCacheService,
} from './rbac-cache.service'

function createMockRedisClient(status = 'ready') {
  const client: {
    status: string
    connect: jest.Mock<Promise<void>, []>
    get: jest.Mock<Promise<string | null>, [string]>
    set: jest.Mock<Promise<unknown>, [string, string, 'EX', number]>
    del: jest.Mock<Promise<number>, string[]>
    quit: jest.Mock<Promise<unknown>, []>
    disconnect: jest.Mock<void, [boolean?]>
    on: jest.Mock<unknown, [string, (...args: unknown[]) => void]>
  } = {
    status,
    connect: jest.fn<Promise<void>, []>().mockImplementation(() => {
      client.status = 'ready'
      return Promise.resolve()
    }),
    get: jest.fn<Promise<string | null>, [string]>().mockResolvedValue(null),
    set: jest.fn<Promise<unknown>, [string, string, 'EX', number]>().mockResolvedValue('OK'),
    del: jest.fn<Promise<number>, string[]>().mockResolvedValue(1),
    quit: jest.fn<Promise<unknown>, []>().mockResolvedValue('OK'),
    disconnect: jest.fn<void, [boolean?]>(),
    on: jest.fn<unknown, [string, (...args: unknown[]) => void]>(),
  }

  return client
}

describe('RbacCacheService', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('builds deterministic keys and route tokens', () => {
    expect(buildRbacUserCacheKey(42)).toBe('rbac:user:42')
    expect(buildRbacRoleCacheKey(7)).toBe('rbac:role:7')
    expect(formatRbacRouteKey(HTTPMethod.GET, '/api/v1/roles')).toBe('GET:/api/v1/roles')
  })

  it('reads and writes user (60s TTL) and role (300s TTL) JSON entries', async () => {
    const client = createMockRedisClient()
    const service = new RbacCacheService({ redisClient: client })

    await service.setUser(10, { isActive: true, roleId: 2 })
    expect(client.set).toHaveBeenCalledWith(
      'rbac:user:10',
      JSON.stringify({ isActive: true, roleId: 2 }),
      'EX',
      DEFAULT_RBAC_USER_TTL_SECONDS,
    )

    client.get.mockResolvedValueOnce(JSON.stringify({ isActive: true, roleId: 2 }))
    await expect(service.getUser(10)).resolves.toEqual({ isActive: true, roleId: 2 })

    await service.setRole(2, { isActive: true, routes: ['GET:/api/v1/roles'] })
    expect(client.set).toHaveBeenCalledWith(
      'rbac:role:2',
      JSON.stringify({ isActive: true, routes: ['GET:/api/v1/roles'] }),
      'EX',
      DEFAULT_RBAC_ROLE_TTL_SECONDS,
    )

    client.get.mockResolvedValueOnce(JSON.stringify({ isActive: true, routes: ['GET:/api/v1/roles'] }))
    await expect(service.getRole(2)).resolves.toEqual({ isActive: true, routes: ['GET:/api/v1/roles'] })
  })

  it('handles null, undefined, empty string, corrupted JSON, and malformed schemas safely without throwing', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const client = createMockRedisClient()
    const service = new RbacCacheService({ redisClient: client })

    // null, undefined (runtime safety), empty string -> silent cache miss
    client.get.mockResolvedValueOnce(null)
    await expect(service.getUser(1)).resolves.toBeNull()

    client.get.mockResolvedValueOnce(undefined as unknown as string | null)
    await expect(service.getUser(1)).resolves.toBeNull()

    client.get.mockResolvedValueOnce('')
    await expect(service.getRole(1)).resolves.toBeNull()
    expect(warnSpy).not.toHaveBeenCalled()

    // corrupted JSON -> warn and return null
    client.get.mockResolvedValueOnce('{broken-json')
    await expect(service.getUser(1)).resolves.toBeNull()

    client.get.mockResolvedValueOnce('{broken-role')
    await expect(service.getRole(1)).resolves.toBeNull()

    // schema-invalid JSON -> warn and return null
    client.get.mockResolvedValueOnce(JSON.stringify({ isActive: 'true', roleId: 1 }))
    await expect(service.getUser(1)).resolves.toBeNull()

    client.get.mockResolvedValueOnce(JSON.stringify({ isActive: true, roleId: 'not-a-number' }))
    await expect(service.getUser(1)).resolves.toBeNull()

    client.get.mockResolvedValueOnce(JSON.stringify({ isActive: true, routes: [123] }))
    await expect(service.getRole(1)).resolves.toBeNull()

    expect(warnSpy).toHaveBeenCalledTimes(5)
  })

  it('deduplicates keys on invalidateUsers/invalidateRoles and skips Redis when empty', async () => {
    const client = createMockRedisClient()
    const service = new RbacCacheService({ redisClient: client })

    await service.invalidateUsers([])
    await service.invalidateRoles([])
    expect(client.del).not.toHaveBeenCalled()

    await service.invalidateUser(5)
    expect(client.del).toHaveBeenCalledWith('rbac:user:5')

    await service.invalidateRoles([2, 3, 2])
    expect(client.del).toHaveBeenCalledWith('rbac:role:2', 'rbac:role:3')
  })

  it('coalesces concurrent cold-start connect() calls into a single connection attempt', async () => {
    const client = createMockRedisClient('wait')
    let resolveConnect!: () => void
    client.connect.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveConnect = () => {
            client.status = 'ready'
            resolve()
          }
        }),
    )
    client.get.mockResolvedValue(JSON.stringify({ isActive: true, roleId: 1 }))

    const service = new RbacCacheService({ redisClient: client })

    const pending = Promise.all([service.getUser(1), service.getUser(2), service.getUser(3)])
    await Promise.resolve()
    resolveConnect()

    const results = await pending
    expect(client.connect).toHaveBeenCalledTimes(1)
    expect(client.get).toHaveBeenCalledTimes(3)
    expect(results).toEqual([
      { isActive: true, roleId: 1 },
      { isActive: true, roleId: 1 },
      { isActive: true, roleId: 1 },
    ])
  })

  it('returns null/void safely when REDIS_URL is disabled', async () => {
    const service = new RbacCacheService({ redisUrl: '' })

    await expect(service.getUser(1)).resolves.toBeNull()
    await expect(service.getRole(1)).resolves.toBeNull()
    await expect(service.setUser(1, { isActive: true, roleId: 1 })).resolves.toBeUndefined()
    await expect(service.setRole(1, { isActive: true, routes: [] })).resolves.toBeUndefined()
    await expect(service.invalidateUser(1)).resolves.toBeUndefined()
    await expect(service.invalidateRole(1)).resolves.toBeUndefined()
    await expect(service.onModuleDestroy()).resolves.toBeUndefined()
  })

  it('activates 2s circuit breaker on Redis failure, uses single-flight canary probe, and recovers cleanly', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()
    const client = createMockRedisClient()

    let currentTime = 10_000
    const service = new RbacCacheService({
      redisClient: client,
      cooldownMs: 2_000,
      now: () => currentTime,
    })

    // 1. Failure triggers degraded state + 2s cooldown with exactly 1 warn
    client.get.mockRejectedValueOnce(new Error('ECONNREFUSED'))
    await expect(service.getUser(1)).resolves.toBeNull()
    expect(warnSpy).toHaveBeenCalledTimes(1)

    // 2. Subsequent requests within cooldown skip Redis entirely
    currentTime += 500
    await expect(service.getUser(2)).resolves.toBeNull()
    await expect(service.setUser(2, { isActive: true, roleId: 1 })).resolves.toBeUndefined()
    expect(client.get).toHaveBeenCalledTimes(1)
    expect(client.set).not.toHaveBeenCalled()

    // 3. Past cooldown: 3 parallel requests -> only 1 canary probe hits Redis
    currentTime += 2_000
    let resolveProbe!: (value: string | null) => void
    client.get.mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          resolveProbe = resolve
        }),
    )

    const concurrent = Promise.all([service.getUser(10), service.getUser(11), service.getUser(12)])
    await Promise.resolve()
    expect(client.get).toHaveBeenCalledTimes(2)

    resolveProbe(JSON.stringify({ isActive: true, roleId: 9 }))
    const [probeResult, bypassed1, bypassed2] = await concurrent

    expect(probeResult).toEqual({ isActive: true, roleId: 9 })
    expect(bypassed1).toBeNull()
    expect(bypassed2).toBeNull()
    expect(logSpy).toHaveBeenCalledTimes(1)

    // 4. Recovered: next request hits Redis normally
    client.get.mockResolvedValueOnce(JSON.stringify({ isActive: true, roleId: 4 }))
    await expect(service.getUser(15)).resolves.toEqual({ isActive: true, roleId: 4 })
    expect(client.get).toHaveBeenCalledTimes(3)
  })

  it('falls back to null without hanging when Redis command exceeds timeout', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const client = createMockRedisClient()
    let releaseSlow!: () => void
    const slowPromise = new Promise<string | null>((resolve) => {
      releaseSlow = () => resolve(null)
    })
    client.get.mockReturnValueOnce(slowPromise)

    const service = new RbacCacheService({
      redisClient: client,
      redisTimeoutMs: 30,
      cooldownMs: 2_000,
    })

    await expect(service.getUser(77)).resolves.toBeNull()
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain('timed out')

    releaseSlow()
  })

  it('shuts down cleanly via quit() when ready and disconnect(false) when not ready or quit fails', async () => {
    const readyClient = createMockRedisClient('ready')
    const readyService = new RbacCacheService({ redisClient: readyClient })
    await readyService.onModuleDestroy()
    expect(readyClient.quit).toHaveBeenCalledTimes(1)
    expect(readyClient.disconnect).not.toHaveBeenCalled()

    const failingQuitClient = createMockRedisClient('ready')
    failingQuitClient.quit.mockRejectedValueOnce(new Error('socket closed'))
    const failingService = new RbacCacheService({ redisClient: failingQuitClient })
    await failingService.onModuleDestroy()
    expect(failingQuitClient.disconnect).toHaveBeenCalledWith(false)

    const waitClient = createMockRedisClient('wait') as RbacCacheRedisClient
    const waitService = new RbacCacheService({ redisClient: waitClient })
    await waitService.onModuleDestroy()
    expect((waitClient as ReturnType<typeof createMockRedisClient>).quit).not.toHaveBeenCalled()
    expect((waitClient as ReturnType<typeof createMockRedisClient>).disconnect).toHaveBeenCalledWith(false)
  })
})
