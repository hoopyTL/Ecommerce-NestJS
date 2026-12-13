import { ConnectionOptions } from 'bullmq'

export interface RedisConnectionOptionOverrides {
  enableOfflineQueue?: boolean
}

export function parseRedisConnectionOptions(
  redisUrl: string,
  options?: RedisConnectionOptionOverrides,
): ConnectionOptions {
  const url = new URL(redisUrl)
  const { protocol, hostname, port, username, password, pathname } = url

  if (protocol !== 'redis:' && protocol !== 'rediss:') {
    throw new Error(`Invalid REDIS_URL protocol: ${protocol}`)
  }

  if (!hostname) {
    throw new Error('Invalid REDIS_URL: missing hostname')
  }

  const parsedPort = port ? Number(port) : 6379
  if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    throw new Error(`Invalid REDIS_URL port: ${port}`)
  }

  const connection: ConnectionOptions = {
    host: hostname,
    port: parsedPort,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  }

  if (username) connection.username = decodeURIComponent(username)
  if (password) connection.password = decodeURIComponent(password)

  if (pathname && pathname !== '/') {
    const rawDb = pathname.slice(1)
    if (!/^\d+$/.test(rawDb)) {
      throw new Error(`Invalid REDIS_URL database index: ${rawDb}`)
    }
    connection.db = Number(rawDb)
  }

  if (protocol === 'rediss:') connection.tls = {}
  if (options?.enableOfflineQueue !== undefined) connection.enableOfflineQueue = options.enableOfflineQueue

  return connection
}
