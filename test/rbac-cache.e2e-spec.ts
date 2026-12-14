import { Logger } from '@nestjs/common'
import { DiscoveryModule, DiscoveryService, MetadataScanner } from '@nestjs/core'
import { NestExpressApplication } from '@nestjs/platform-express'
import { Test, TestingModule } from '@nestjs/testing'
import { UserStatus } from '@prisma/client'
import Redis, { RedisOptions } from 'ioredis'
import * as request from 'supertest'
import { AppModule } from 'src/app.module'
import { envConfig } from 'src/shared/config/env.config'
import { parseRedisConnectionOptions } from 'src/shared/config/redis.config'
import { HTTPMethod } from 'src/shared/constants/http-method.constant'
import { RoleName } from 'src/shared/constants/role.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { buildRbacRoleCacheKey, buildRbacUserCacheKey, RbacCacheService } from 'src/shared/services/rbac-cache.service'
import { TokenService } from 'src/shared/services/token.service'
import { collectProtectedRoutes, syncPermissions } from '../scripts/sync-permissions'

interface ErrorResponseBody {
  statusCode: number
  message: string
}

describe('RBAC 2-Tier Redis Cache (e2e — PostgreSQL + Redis)', () => {
  const runId = `rbac_cache_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const apiPrefix = `/${envConfig.API_PREFIX.replace(/^\/+|\/+$/g, '')}`
  const clientIp = '198.51.100.81'

  let app: NestExpressApplication
  let prismaService: PrismaService
  let rbacCacheService: RbacCacheService
  let tokenService: TokenService
  let inspectRedis: Redis | null = null

  let adminRoleId: number
  let adminUserId: number
  let adminAccessToken: string

  let listRolesPermId: number
  let listLangsPermId: number
  let customHeadLangPermId: number

  const createdUserIds: number[] = []
  const createdRoleIds: number[] = []
  const createdPermissionIds: number[] = []

  const createTempUser = async (params: {
    key: string
    roleId: number
    roleName: string
    status?: UserStatus
  }): Promise<{ userId: number; email: string; token: string }> => {
    const email = `${params.key}-${runId}@rbac-cache.local`
    const user = await prismaService.user.create({
      data: {
        email,
        name: `RBAC Cache ${params.key}`,
        password: 'hashed-password-placeholder',
        phoneNumber: '0900123456',
        roleId: params.roleId,
        status: params.status ?? UserStatus.ACTIVE,
      },
    })
    createdUserIds.push(user.id)

    const token = await tokenService.signAccessToken({
      userId: user.id,
      deviceId: 1,
      roleId: params.roleId,
      roleName: params.roleName,
    })

    return { userId: user.id, email, token }
  }

  beforeAll(async () => {
    if (envConfig.REDIS_URL) {
      const baseOptions = parseRedisConnectionOptions(envConfig.REDIS_URL, {
        enableOfflineQueue: true,
      }) as RedisOptions
      inspectRedis = new Redis({
        ...baseOptions,
        maxRetriesPerRequest: 2,
      })
      inspectRedis.on('error', () => undefined)
    }

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    }).compile()

    app = moduleFixture.createNestApplication<NestExpressApplication>()
    app.set('trust proxy', 1)
    app.setGlobalPrefix(envConfig.API_PREFIX)
    await app.init()

    prismaService = app.get(PrismaService)
    rbacCacheService = app.get(RbacCacheService)
    tokenService = app.get(TokenService)

    const discoveryService = app.get(DiscoveryService)
    const metadataScanner = app.get(MetadataScanner)
    const routes = collectProtectedRoutes(discoveryService, metadataScanner, envConfig.API_PREFIX)
    await syncPermissions(prismaService, routes, { rbacCacheService })

    const [adminRole, listRolesPerm, listLangsPerm] = await Promise.all([
      prismaService.role.findFirstOrThrow({
        where: { name: RoleName.Admin, isActive: true, deletedAt: null },
      }),
      prismaService.permission.findFirstOrThrow({
        where: { path: `${apiPrefix}/roles`, method: HTTPMethod.GET, deletedAt: null },
      }),
      prismaService.permission.findFirstOrThrow({
        where: { path: `${apiPrefix}/languages`, method: HTTPMethod.GET, deletedAt: null },
      }),
    ])

    adminRoleId = adminRole.id
    listRolesPermId = listRolesPerm.id
    listLangsPermId = listLangsPerm.id

    const admin = await createTempUser({
      key: 'admin',
      roleId: adminRoleId,
      roleName: RoleName.Admin,
    })
    adminUserId = admin.userId
    adminAccessToken = admin.token

    // Isolated HEAD permission on /api/v1/languages so PUT/DELETE /permissions/:id never mutates the 55 catalog rows
    const customHeadPerm = await prismaService.permission.create({
      data: {
        name: `HEAD Languages ${runId}`,
        path: `${apiPrefix}/languages`,
        method: HTTPMethod.HEAD,
        module: 'LANGUAGES',
        description: 'Isolated test permission for RBAC cache invalidation',
        createdById: adminUserId,
        updatedById: adminUserId,
      },
    })
    customHeadLangPermId = customHeadPerm.id
    createdPermissionIds.push(customHeadPerm.id)
  })

  afterAll(async () => {
    await Promise.all([
      rbacCacheService.invalidateUsers(createdUserIds),
      rbacCacheService.invalidateRoles(createdRoleIds),
    ])

    if (createdUserIds.length > 0) {
      await prismaService.user.deleteMany({ where: { id: { in: createdUserIds } } })
    }
    if (createdRoleIds.length > 0) {
      await prismaService.role.deleteMany({ where: { id: { in: createdRoleIds } } })
    }
    if (createdPermissionIds.length > 0) {
      await prismaService.permission.deleteMany({ where: { id: { in: createdPermissionIds } } })
    }

    if (inspectRedis) {
      try {
        await inspectRedis.quit()
      } catch {
        inspectRedis.disconnect(false)
      }
      inspectRedis = null
    }

    await app.close()
  })

  it('1. caches Tier 1 (user, 60s) and Tier 2 (role, 300s) in Redis and serves subsequent requests with 0 DB queries', async () => {
    const role = await prismaService.role.create({
      data: {
        name: `__TEST_CACHE_HIT_${runId}`,
        description: 'Cache hit test role',
        isActive: true,
        permissions: { connect: [{ id: listRolesPermId }] },
      },
    })
    createdRoleIds.push(role.id)

    const user = await createTempUser({ key: 'hit', roleId: role.id, roleName: role.name })

    // Warm up both cache tiers on Request 1
    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${user.token}`)
      .expect(200)

    if (inspectRedis) {
      const [userRaw, roleRaw, userTtl, roleTtl] = await Promise.all([
        inspectRedis.get(buildRbacUserCacheKey(user.userId)),
        inspectRedis.get(buildRbacRoleCacheKey(role.id)),
        inspectRedis.ttl(buildRbacUserCacheKey(user.userId)),
        inspectRedis.ttl(buildRbacRoleCacheKey(role.id)),
      ])

      expect(JSON.parse(userRaw ?? 'null')).toEqual({ isActive: true, roleId: role.id })
      expect(JSON.parse(roleRaw ?? 'null')).toEqual({
        isActive: true,
        routes: [`${HTTPMethod.GET}:${apiPrefix}/roles`],
      })
      expect(userTtl).toBeGreaterThan(0)
      expect(userTtl).toBeLessThanOrEqual(60)
      expect(roleTtl).toBeGreaterThan(0)
      expect(roleTtl).toBeLessThanOrEqual(300)
    }

    // Request 2 must hit both cache tiers without querying User or Role tables in PostgreSQL
    const userFindFirstSpy = jest.spyOn(prismaService.user, 'findFirst')
    const roleFindFirstSpy = jest.spyOn(prismaService.role, 'findFirst')
    try {
      await request(app.getHttpServer())
        .get(`${apiPrefix}/roles`)
        .set('X-Forwarded-For', clientIp)
        .set('Authorization', `Bearer ${user.token}`)
        .expect(200)

      expect(userFindFirstSpy).not.toHaveBeenCalled()
      expect(roleFindFirstSpy).not.toHaveBeenCalled()
    } finally {
      userFindFirstSpy.mockRestore()
      roleFindFirstSpy.mockRestore()
    }
  })

  it('2. enforces Instant Revocation via PUT /users/:id (BLOCKED) and DELETE /users/:id using the same valid JWT', async () => {
    const role = await prismaService.role.create({
      data: {
        name: `__TEST_CACHE_REVOKE_${runId}`,
        description: 'Instant revocation role',
        isActive: true,
        permissions: { connect: [{ id: listRolesPermId }] },
      },
    })
    createdRoleIds.push(role.id)

    const blockedUser = await createTempUser({ key: 'block-target', roleId: role.id, roleName: role.name })
    const deletedUser = await createTempUser({ key: 'delete-target', roleId: role.id, roleName: role.name })

    // Warm up Tier 1 cache for both users
    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${blockedUser.token}`)
      .expect(200)
    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${deletedUser.token}`)
      .expect(200)

    // Admin blocks user via UserService -> invalidates rbac:user:${blockedUser.userId}
    await request(app.getHttpServer())
      .put(`${apiPrefix}/users/${blockedUser.userId}`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({
        email: blockedUser.email,
        name: 'Blocked User',
        phoneNumber: '0900123456',
        avatar: null,
        roleId: role.id,
        status: UserStatus.BLOCKED,
      })
      .expect(200)

    const blockedRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${blockedUser.token}`)
      .expect(403)
    expect((blockedRes.body as ErrorResponseBody).message).toBe('Error.Forbidden')

    if (inspectRedis) {
      const negativeCached = await inspectRedis.get(buildRbacUserCacheKey(blockedUser.userId))
      expect(JSON.parse(negativeCached ?? 'null')).toEqual({ isActive: false, roleId: role.id })
    }

    // Admin soft-deletes second user via UserService -> invalidates rbac:user:${deletedUser.userId}
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/users/${deletedUser.userId}`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .expect(200)

    const deletedRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${deletedUser.token}`)
      .expect(403)
    expect((deletedRes.body as ErrorResponseBody).message).toBe('Error.Forbidden')
  })

  it('3. enforces Stale JWT role downgrade immediately when PUT /users/:id changes roleId', async () => {
    const [privilegedRole, restrictedRole] = await Promise.all([
      prismaService.role.create({
        data: {
          name: `__TEST_CACHE_PRIV_${runId}`,
          description: 'Role with GET /roles',
          isActive: true,
          permissions: { connect: [{ id: listRolesPermId }] },
        },
      }),
      prismaService.role.create({
        data: {
          name: `__TEST_CACHE_RESTRICTED_${runId}`,
          description: 'Role with GET /languages only',
          isActive: true,
          permissions: { connect: [{ id: listLangsPermId }] },
        },
      }),
    ])
    createdRoleIds.push(privilegedRole.id, restrictedRole.id)

    const downgradedUser = await createTempUser({
      key: 'downgrade',
      roleId: privilegedRole.id,
      roleName: privilegedRole.name,
    })

    // Populate Tier 1 & Tier 2 cache with privilegedRole
    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${downgradedUser.token}`)
      .expect(200)

    // Admin downgrades user to restrictedRole via API
    await request(app.getHttpServer())
      .put(`${apiPrefix}/users/${downgradedUser.userId}`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({
        email: downgradedUser.email,
        name: 'Downgraded User',
        phoneNumber: '0900123456',
        avatar: null,
        roleId: restrictedRole.id,
        status: UserStatus.ACTIVE,
      })
      .expect(200)

    // Same old JWT (still claiming privilegedRole in payload) must now be denied GET /roles and allowed GET /languages
    const deniedRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${downgradedUser.token}`)
      .expect(403)
    expect((deniedRes.body as ErrorResponseBody).message).toBe('Error.Forbidden')

    await request(app.getHttpServer())
      .get(`${apiPrefix}/languages`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${downgradedUser.token}`)
      .expect(200)
  })

  it('4. invalidates Tier 2 role cache via PUT/DELETE /roles/:id and PUT/DELETE /permissions/:id', async () => {
    const [mutableRole, deletableRole] = await Promise.all([
      prismaService.role.create({
        data: {
          name: `__TEST_CACHE_ROLE_MUT_${runId}`,
          description: 'Mutable role',
          isActive: true,
          permissions: { connect: [{ id: listRolesPermId }, { id: customHeadLangPermId }] },
        },
      }),
      prismaService.role.create({
        data: {
          name: `__TEST_CACHE_ROLE_DEL_${runId}`,
          description: 'Deletable role',
          isActive: true,
          permissions: { connect: [{ id: listRolesPermId }] },
        },
      }),
    ])
    createdRoleIds.push(mutableRole.id, deletableRole.id)

    const [roleUser, deleteRoleUser] = await Promise.all([
      createTempUser({ key: 'role-mut', roleId: mutableRole.id, roleName: mutableRole.name }),
      createTempUser({ key: 'role-del', roleId: deletableRole.id, roleName: deletableRole.name }),
    ])

    // Warm up cache for both roles
    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${roleUser.token}`)
      .expect(200)
    await request(app.getHttpServer())
      .head(`${apiPrefix}/languages`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${roleUser.token}`)
      .expect(200)
    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${deleteRoleUser.token}`)
      .expect(200)

    // 4a. PUT /permissions/:id changes path -> linked mutableRole cache invalidated -> HEAD /languages denied immediately
    const permUpdateRes = await request(app.getHttpServer())
      .put(`${apiPrefix}/permissions/${customHeadLangPermId}`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({
        name: `HEAD Languages Renamed ${runId}`,
        path: `${apiPrefix}/__renamed-${runId}`,
        method: HTTPMethod.HEAD,
        module: 'LANGUAGES',
        description: 'Renamed path',
      })
      .expect(200)
    // Ensure clean Permission DTO response without leaking internal roles relation
    const updatedPermData = (permUpdateRes.body as { data: Record<string, unknown> }).data
    expect('roles' in updatedPermData).toBe(false)

    await request(app.getHttpServer())
      .head(`${apiPrefix}/languages`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${roleUser.token}`)
      .expect(403)

    // Restore path -> HEAD /languages works again (repopulates cache) -> then DELETE /permissions/:id invalidates cache
    await request(app.getHttpServer())
      .put(`${apiPrefix}/permissions/${customHeadLangPermId}`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({
        name: `HEAD Languages ${runId}`,
        path: `${apiPrefix}/languages`,
        method: HTTPMethod.HEAD,
        module: 'LANGUAGES',
        description: 'Restored path',
      })
      .expect(200)

    await request(app.getHttpServer())
      .head(`${apiPrefix}/languages`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${roleUser.token}`)
      .expect(200)

    await request(app.getHttpServer())
      .delete(`${apiPrefix}/permissions/${customHeadLangPermId}`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .expect(200)

    await request(app.getHttpServer())
      .head(`${apiPrefix}/languages`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${roleUser.token}`)
      .expect(403)

    // 4b. PUT /roles/:id removes GET /roles permission -> denied immediately
    await request(app.getHttpServer())
      .put(`${apiPrefix}/roles/${mutableRole.id}`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({
        name: mutableRole.name,
        description: 'Removed permissions',
        isActive: true,
        permissionIds: [],
      })
      .expect(200)

    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${roleUser.token}`)
      .expect(403)

    // Re-grant permission, warm up, then deactivate role via PUT /roles/:id (isActive: false)
    await request(app.getHttpServer())
      .put(`${apiPrefix}/roles/${mutableRole.id}`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({
        name: mutableRole.name,
        description: 'Re-granted',
        isActive: true,
        permissionIds: [listRolesPermId],
      })
      .expect(200)

    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${roleUser.token}`)
      .expect(200)

    await request(app.getHttpServer())
      .put(`${apiPrefix}/roles/${mutableRole.id}`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .send({
        name: mutableRole.name,
        description: 'Deactivated',
        isActive: false,
        permissionIds: [listRolesPermId],
      })
      .expect(200)

    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${roleUser.token}`)
      .expect(403)

    // 4c. DELETE /roles/:id soft-deletes deletableRole -> denied immediately
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/roles/${deletableRole.id}`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .expect(200)

    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('X-Forwarded-For', clientIp)
      .set('Authorization', `Bearer ${deleteRoleUser.token}`)
      .expect(403)
  })

  it('5. falls back transparently to PostgreSQL when Redis is unreachable and closes cleanly with 0 open handles', async () => {
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined)
    let fallbackApp: NestExpressApplication | undefined
    const unreachableCache = new RbacCacheService({
      redisUrl: 'redis://127.0.0.1:1',
      redisTimeoutMs: 100,
      cooldownMs: 2_000,
    })

    const role = await prismaService.role.create({
      data: {
        name: `__TEST_CACHE_FALLBACK_${runId}`,
        description: 'Fallback DB role',
        isActive: true,
        permissions: { connect: [{ id: listRolesPermId }] },
      },
    })
    createdRoleIds.push(role.id)

    const fallbackUser = await createTempUser({ key: 'fallback', roleId: role.id, roleName: role.name })

    try {
      const fallbackModule: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(RbacCacheService)
        .useValue(unreachableCache)
        .compile()

      fallbackApp = fallbackModule.createNestApplication<NestExpressApplication>()
      fallbackApp.set('trust proxy', 1)
      fallbackApp.setGlobalPrefix(envConfig.API_PREFIX)
      await fallbackApp.init()

      // Allowed route must still return 200 via PostgreSQL fallback (never 500)
      await request(fallbackApp.getHttpServer())
        .get(`${apiPrefix}/roles`)
        .set('X-Forwarded-For', '198.51.100.82')
        .set('Authorization', `Bearer ${fallbackUser.token}`)
        .expect(200)

      // Unauthorized route must still return 403 via PostgreSQL fallback
      const forbiddenRes = await request(fallbackApp.getHttpServer())
        .get(`${apiPrefix}/users`)
        .set('X-Forwarded-For', '198.51.100.82')
        .set('Authorization', `Bearer ${fallbackUser.token}`)
        .expect(403)
      expect((forbiddenRes.body as ErrorResponseBody).message).toBe('Error.Forbidden')

      const cacheWarns = warnSpy.mock.calls.filter((args) => String(args[0]).includes('Redis RBAC cache unavailable'))
      expect(cacheWarns).toHaveLength(1)
    } finally {
      warnSpy.mockRestore()
      if (fallbackApp) {
        await fallbackApp.close()
      } else {
        await unreachableCache.onModuleDestroy()
      }
    }
  })
})
