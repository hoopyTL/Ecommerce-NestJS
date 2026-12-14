import { Logger } from '@nestjs/common'
import { BaseResilientRedisClient, ResilientRedisRunner } from './resilient-redis.runner'

interface MockClient extends BaseResilientRedisClient {
  status: string
  connect: jest.Mock<Promise<void>, []>
  ping: jest.Mock<Promise<string>, []>
  quit: jest.Mock<Promise<unknown>, []>
  disconnect: jest.Mock<void, [boolean?]>
  on: jest.Mock<unknown, [string, (...args: unknown[]) => void]>
}

function createMockClient(status = 'ready'): MockClient {
  const client: MockClient = {
    status,
    connect: jest.fn<Promise<void>, []>().mockImplementation(() => {
      client.status = 'ready'
      return Promise.resolve()
    }),
    ping: jest.fn<Promise<string>, []>().mockResolvedValue('PONG'),
    quit: jest.fn<Promise<unknown>, []>().mockResolvedValue('OK'),
    disconnect: jest.fn<void, [boolean?]>(),
    on: jest.fn<unknown, [string, (...args: unknown[]) => void]>(),
  }
  return client
}

describe('ResilientRedisRunner', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('invokes lazy fallback only when disabled or failing and never when Redis succeeds', async () => {
    const client = createMockClient('ready')
    const logger = new Logger('RunnerTest')
    const runner = new ResilientRedisRunner<MockClient>({
      label: 'Test Redis',
      logger,
      fallbackDescription: 'local fallback',
      recoveredDescription: 'Redis mode',
      redisClient: client,
    })

    const fallback = jest.fn(() => 'FALLBACK')
    await expect(runner.execute((c) => c.ping(), fallback)).resolves.toBe('PONG')
    expect(fallback).not.toHaveBeenCalled()

    const disabledRunner = new ResilientRedisRunner<MockClient>({
      label: 'Disabled Redis',
      logger,
      fallbackDescription: 'local fallback',
      recoveredDescription: 'Redis mode',
      redisUrl: '',
    })
    await expect(disabledRunner.execute((c) => c.ping(), fallback)).resolves.toBe('FALLBACK')
    expect(fallback).toHaveBeenCalledTimes(1)
  })

  it('isolates circuit breaker state completely between independent runner instances', async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    let currentTime = 1_000
    const failingClient = createMockClient('ready')
    failingClient.ping.mockRejectedValueOnce(new Error('Connection refused'))
    const healthyClient = createMockClient('ready')

    const runnerA = new ResilientRedisRunner<MockClient>({
      label: 'Runner A',
      logger: new Logger('RunnerA'),
      fallbackDescription: 'fallback A',
      recoveredDescription: 'Redis A',
      redisClient: failingClient,
      cooldownMs: 2_000,
      now: () => currentTime,
    })
    const runnerB = new ResilientRedisRunner<MockClient>({
      label: 'Runner B',
      logger: new Logger('RunnerB'),
      fallbackDescription: 'fallback B',
      recoveredDescription: 'Redis B',
      redisClient: healthyClient,
      cooldownMs: 2_000,
      now: () => currentTime,
    })

    // Runner A trips its circuit breaker
    await expect(
      runnerA.execute(
        (c) => c.ping(),
        () => 'FALLBACK_A',
      ),
    ).resolves.toBe('FALLBACK_A')
    currentTime += 500
    await expect(
      runnerA.execute(
        (c) => c.ping(),
        () => 'FALLBACK_A',
      ),
    ).resolves.toBe('FALLBACK_A')
    expect(failingClient.ping).toHaveBeenCalledTimes(1)

    // Runner B remains healthy and unaffected by Runner A's cooldown
    await expect(
      runnerB.execute(
        (c) => c.ping(),
        () => 'FALLBACK_B',
      ),
    ).resolves.toBe('PONG')
    expect(healthyClient.ping).toHaveBeenCalledTimes(1)
  })

  it('coalesces concurrent cold-start connect() calls and enforces timeout + canary recovery', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation()
    let currentTime = 5_000

    const client = createMockClient('wait')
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

    const runner = new ResilientRedisRunner<MockClient>({
      label: 'Canary Redis',
      logger: new Logger('CanaryTest'),
      fallbackDescription: 'fallback',
      recoveredDescription: 'Redis',
      redisClient: client,
      redisTimeoutMs: 50,
      cooldownMs: 2_000,
      now: () => currentTime,
    })

    const coldStart = Promise.all([
      runner.execute(
        (c) => c.ping(),
        () => 'FB',
      ),
      runner.execute(
        (c) => c.ping(),
        () => 'FB',
      ),
    ])
    await Promise.resolve()
    resolveConnect()
    await expect(coldStart).resolves.toEqual(['PONG', 'PONG'])
    expect(client.connect).toHaveBeenCalledTimes(1)

    // Trigger timeout -> enters degraded cooldown
    let releaseSlow!: () => void
    client.ping.mockReturnValueOnce(
      new Promise<string>((resolve) => {
        releaseSlow = () => resolve('LATE')
      }),
    )
    await expect(
      runner.execute(
        (c) => c.ping(),
        () => 'FB',
      ),
    ).resolves.toBe('FB')
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain('timed out')
    releaseSlow()

    // Past cooldown -> single canary probe
    currentTime += 2_500
    let resolveProbe!: (value: string) => void
    client.ping.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolveProbe = resolve
        }),
    )

    const probeWave = Promise.all([
      runner.execute(
        (c) => c.ping(),
        () => 'FB',
      ),
      runner.execute(
        (c) => c.ping(),
        () => 'FB',
      ),
    ])
    await Promise.resolve()
    resolveProbe('PONG_RECOVERED')

    await expect(probeWave).resolves.toEqual(['PONG_RECOVERED', 'FB'])
    expect(logSpy).toHaveBeenCalledTimes(1)
  })

  it('closes ready client via quit() with disconnect(false) fallback on error or non-ready status', async () => {
    const logger = new Logger('ShutdownTest')
    const readyClient = createMockClient('ready')
    const readyRunner = new ResilientRedisRunner<MockClient>({
      label: 'Ready',
      logger,
      fallbackDescription: 'fb',
      recoveredDescription: 'redis',
      redisClient: readyClient,
    })
    await readyRunner.destroy()
    expect(readyClient.quit).toHaveBeenCalledTimes(1)
    expect(readyClient.disconnect).not.toHaveBeenCalled()

    const failingClient = createMockClient('ready')
    failingClient.quit.mockRejectedValueOnce(new Error('closed'))
    const failingRunner = new ResilientRedisRunner<MockClient>({
      label: 'Failing',
      logger,
      fallbackDescription: 'fb',
      recoveredDescription: 'redis',
      redisClient: failingClient,
    })
    await failingRunner.destroy()
    expect(failingClient.disconnect).toHaveBeenCalledWith(false)

    const waitClient = createMockClient('wait')
    const waitRunner = new ResilientRedisRunner<MockClient>({
      label: 'Wait',
      logger,
      fallbackDescription: 'fb',
      recoveredDescription: 'redis',
      redisClient: waitClient,
    })
    await waitRunner.destroy()
    expect(waitClient.quit).not.toHaveBeenCalled()
    expect(waitClient.disconnect).toHaveBeenCalledWith(false)
  })
})
