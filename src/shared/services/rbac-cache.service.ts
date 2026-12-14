import { Inject, Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common'
import { HTTPMethodType } from 'src/shared/constants/http-method.constant'
import {
  BaseResilientRedisClient,
  DEFAULT_REDIS_COOLDOWN_MS,
  DEFAULT_REDIS_SHUTDOWN_TIMEOUT_MS,
  DEFAULT_REDIS_TIMEOUT_MS,
  ResilientRedisRunner,
} from './resilient-redis.runner'

export const RBAC_CACHE_OPTIONS = Symbol('RBAC_CACHE_OPTIONS')

export const RBAC_USER_CACHE_KEY_PREFIX = 'rbac:user:'
export const RBAC_ROLE_CACHE_KEY_PREFIX = 'rbac:role:'

export const DEFAULT_RBAC_USER_TTL_SECONDS = 60
export const DEFAULT_RBAC_ROLE_TTL_SECONDS = 300
export const DEFAULT_RBAC_REDIS_TIMEOUT_MS = DEFAULT_REDIS_TIMEOUT_MS
export const DEFAULT_RBAC_COOLDOWN_MS = DEFAULT_REDIS_COOLDOWN_MS
export const RBAC_REDIS_SHUTDOWN_TIMEOUT_MS = DEFAULT_REDIS_SHUTDOWN_TIMEOUT_MS

export interface RbacUserCacheEntry {
  isActive: boolean
  roleId: number | null
}

export interface RbacRoleCacheEntry {
  isActive: boolean
  routes: string[]
}

export interface RbacCacheRedisClient extends BaseResilientRedisClient {
  get(key: string): Promise<string | null>
  set(key: string, value: string, expiryMode: 'EX', time: number): Promise<unknown>
  del(...keys: string[]): Promise<number>
}

export interface RbacCacheOptions {
  redisUrl?: string
  redisClient?: RbacCacheRedisClient | null
  userTtlSeconds?: number
  roleTtlSeconds?: number
  redisTimeoutMs?: number
  cooldownMs?: number
  now?: () => number
}

export function buildRbacUserCacheKey(userId: number): string {
  return `${RBAC_USER_CACHE_KEY_PREFIX}${userId}`
}

export function buildRbacRoleCacheKey(roleId: number): string {
  return `${RBAC_ROLE_CACHE_KEY_PREFIX}${roleId}`
}

export function formatRbacRouteKey(method: HTTPMethodType, path: string): string {
  return `${method}:${path}`
}

function isValidUserCacheEntry(value: unknown): value is RbacUserCacheEntry {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  const isValidRoleId =
    candidate.roleId === null || (typeof candidate.roleId === 'number' && Number.isInteger(candidate.roleId))
  return typeof candidate.isActive === 'boolean' && isValidRoleId
}

function isValidRoleCacheEntry(value: unknown): value is RbacRoleCacheEntry {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.isActive === 'boolean' &&
    Array.isArray(candidate.routes) &&
    candidate.routes.every((route) => typeof route === 'string')
  )
}

@Injectable()
export class RbacCacheService implements OnModuleDestroy {
  private readonly logger = new Logger(RbacCacheService.name)
  private readonly userTtlSeconds: number
  private readonly roleTtlSeconds: number
  private readonly redisRunner: ResilientRedisRunner<RbacCacheRedisClient>

  constructor(
    @Optional()
    @Inject(RBAC_CACHE_OPTIONS)
    options?: RbacCacheOptions,
  ) {
    this.userTtlSeconds = options?.userTtlSeconds ?? DEFAULT_RBAC_USER_TTL_SECONDS
    this.roleTtlSeconds = options?.roleTtlSeconds ?? DEFAULT_RBAC_ROLE_TTL_SECONDS

    this.redisRunner = new ResilientRedisRunner<RbacCacheRedisClient>({
      label: 'Redis RBAC cache',
      logger: this.logger,
      fallbackDescription: 'PostgreSQL',
      recoveredDescription: 'Redis-backed RBAC caching',
      redisUrl: options?.redisUrl,
      redisClient: options?.redisClient,
      redisTimeoutMs: options?.redisTimeoutMs,
      cooldownMs: options?.cooldownMs,
      shutdownTimeoutMs: RBAC_REDIS_SHUTDOWN_TIMEOUT_MS,
      now: options?.now,
    })
  }

  async getUser(userId: number): Promise<RbacUserCacheEntry | null> {
    const key = buildRbacUserCacheKey(userId)
    const raw = await this.redisRunner.execute<string | null>(
      (client) => client.get(key),
      () => null,
    )
    if (!raw || typeof raw !== 'string') {
      return null
    }

    try {
      const parsed: unknown = JSON.parse(raw)
      if (!isValidUserCacheEntry(parsed)) {
        this.logger.warn({ key }, 'Malformed RBAC user cache entry ignored')
        return null
      }
      return parsed
    } catch {
      this.logger.warn({ key }, 'Corrupted JSON in RBAC user cache ignored')
      return null
    }
  }

  async setUser(userId: number, entry: RbacUserCacheEntry): Promise<void> {
    const key = buildRbacUserCacheKey(userId)
    const serialized = JSON.stringify(entry)
    await this.redisRunner.execute<void>(
      async (client) => {
        await client.set(key, serialized, 'EX', this.userTtlSeconds)
      },
      () => undefined,
    )
  }

  async getRole(roleId: number): Promise<RbacRoleCacheEntry | null> {
    const key = buildRbacRoleCacheKey(roleId)
    const raw = await this.redisRunner.execute<string | null>(
      (client) => client.get(key),
      () => null,
    )
    if (!raw || typeof raw !== 'string') {
      return null
    }

    try {
      const parsed: unknown = JSON.parse(raw)
      if (!isValidRoleCacheEntry(parsed)) {
        this.logger.warn({ key }, 'Malformed RBAC role cache entry ignored')
        return null
      }
      return parsed
    } catch {
      this.logger.warn({ key }, 'Corrupted JSON in RBAC role cache ignored')
      return null
    }
  }

  async setRole(roleId: number, entry: RbacRoleCacheEntry): Promise<void> {
    const key = buildRbacRoleCacheKey(roleId)
    const serialized = JSON.stringify(entry)
    await this.redisRunner.execute<void>(
      async (client) => {
        await client.set(key, serialized, 'EX', this.roleTtlSeconds)
      },
      () => undefined,
    )
  }

  async invalidateUser(userId: number): Promise<void> {
    await this.invalidateUsers([userId])
  }

  async invalidateUsers(userIds: number[]): Promise<void> {
    const uniqueIds = [...new Set(userIds.filter((id) => Number.isInteger(id)))]
    if (uniqueIds.length === 0) {
      return
    }
    const keys = uniqueIds.map((id) => buildRbacUserCacheKey(id))
    await this.redisRunner.execute<void>(
      async (client) => {
        await client.del(...keys)
      },
      () => undefined,
    )
  }

  async invalidateRole(roleId: number): Promise<void> {
    await this.invalidateRoles([roleId])
  }

  async invalidateRoles(roleIds: number[]): Promise<void> {
    const uniqueIds = [...new Set(roleIds.filter((id) => Number.isInteger(id)))]
    if (uniqueIds.length === 0) {
      return
    }
    const keys = uniqueIds.map((id) => buildRbacRoleCacheKey(id))
    await this.redisRunner.execute<void>(
      async (client) => {
        await client.del(...keys)
      },
      () => undefined,
    )
  }

  async onModuleDestroy(): Promise<void> {
    await this.redisRunner.destroy()
  }
}
