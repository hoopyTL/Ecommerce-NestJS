import { INestApplication } from '@nestjs/common'
import { DiscoveryModule, DiscoveryService, MetadataScanner } from '@nestjs/core'
import { Test, TestingModule } from '@nestjs/testing'
import { UserStatus } from '@prisma/client'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from 'src/app.module'
import { envConfig } from 'src/shared/config/env.config'
import { RoleName } from 'src/shared/constants/role.constant'
import { HashingService } from 'src/shared/services/hashing.service'
import { PrismaService } from 'src/shared/services/prisma.service'
import { TokenService } from 'src/shared/services/token.service'
import { collectProtectedRoutes, syncPermissions } from '../scripts/sync-permissions'

describe('User Management Module (e2e)', () => {
  const runId = `user_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const apiPrefix = `/${envConfig.API_PREFIX.replace(/^\/+|\/+$/g, '')}`

  let app: INestApplication<App>
  let prismaService: PrismaService
  let hashingService: HashingService
  let tokenService: TokenService

  let adminRoleId: number
  let clientRoleId: number
  let managerRoleId: number

  let adminUserId: number
  let managerUserId: number
  let restrictedUserId: number
  let oauthUserId: number
  let createdUserId: number
  const extraCreatedUserIds: number[] = []

  let adminToken: string
  let managerToken: string
  let restrictedToken: string

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    }).compile()

    app = moduleFixture.createNestApplication()
    app.setGlobalPrefix(envConfig.API_PREFIX)
    await app.init()

    prismaService = app.get(PrismaService)
    hashingService = app.get(HashingService)
    tokenService = app.get(TokenService)

    const discoveryService = app.get(DiscoveryService)
    const metadataScanner = app.get(MetadataScanner)
    const routes = collectProtectedRoutes(discoveryService, metadataScanner, envConfig.API_PREFIX)
    await syncPermissions(prismaService, routes)

    const [adminRole, clientRole, userPermissions] = await Promise.all([
      prismaService.role.findFirstOrThrow({
        where: { name: RoleName.Admin, isActive: true, deletedAt: null },
      }),
      prismaService.role.findFirstOrThrow({
        where: { name: RoleName.Client, isActive: true, deletedAt: null },
      }),
      prismaService.permission.findMany({
        where: { module: 'USERS', deletedAt: null },
        select: { id: true },
      }),
    ])

    adminRoleId = adminRole.id
    clientRoleId = clientRole.id

    const managerRole = await prismaService.role.create({
      data: {
        name: `__TEST_USER_MANAGER_${runId}`,
        description: 'Manager role with full USERS permissions',
        isActive: true,
        permissions: {
          connect: userPermissions.map((p) => ({ id: p.id })),
        },
      },
    })
    managerRoleId = managerRole.id

    const hashedPassword = await hashingService.hash('SeedPassword123')

    const [adminUser, managerUser, restrictedUser, oauthUser] = await Promise.all([
      prismaService.user.create({
        data: {
          email: `admin-${runId}@test.local`,
          name: 'Test Admin',
          password: hashedPassword,
          phoneNumber: '0900000001',
          roleId: adminRoleId,
          status: UserStatus.ACTIVE,
        },
      }),
      prismaService.user.create({
        data: {
          email: `manager-${runId}@test.local`,
          name: 'Test Manager',
          password: hashedPassword,
          phoneNumber: '0900000002',
          roleId: managerRoleId,
          status: UserStatus.ACTIVE,
        },
      }),
      prismaService.user.create({
        data: {
          email: `client-${runId}@test.local`,
          name: 'Restricted Client',
          password: hashedPassword,
          phoneNumber: '0900000003',
          roleId: clientRoleId,
          status: UserStatus.ACTIVE,
        },
      }),
      prismaService.user.create({
        data: {
          email: `oauth-${runId}@test.local`,
          name: 'Google OAuth User',
          password: hashedPassword,
          phoneNumber: '',
          avatar: null,
          roleId: clientRoleId,
          status: UserStatus.ACTIVE,
        },
      }),
    ])

    adminUserId = adminUser.id
    managerUserId = managerUser.id
    restrictedUserId = restrictedUser.id
    oauthUserId = oauthUser.id

    ;[adminToken, managerToken, restrictedToken] = await Promise.all([
      tokenService.signAccessToken({
        userId: adminUserId,
        deviceId: 1,
        roleId: adminRoleId,
        roleName: RoleName.Admin,
      }),
      tokenService.signAccessToken({
        userId: managerUserId,
        deviceId: 2,
        roleId: managerRoleId,
        roleName: managerRole.name,
      }),
      tokenService.signAccessToken({
        userId: restrictedUserId,
        deviceId: 3,
        roleId: clientRoleId,
        roleName: RoleName.Client,
      }),
    ])
  })

  afterAll(async () => {
    const allUserIds = [
      adminUserId,
      managerUserId,
      restrictedUserId,
      oauthUserId,
      createdUserId,
      ...extraCreatedUserIds,
    ].filter(Boolean)

    if (allUserIds.length > 0) {
      await prismaService.refreshToken.deleteMany({ where: { userId: { in: allUserIds } } })
      await prismaService.device.deleteMany({ where: { userId: { in: allUserIds } } })
      await prismaService.user.deleteMany({ where: { id: { in: allUserIds } } })
    }
    if (managerRoleId) {
      await prismaService.role.deleteMany({ where: { id: managerRoleId } })
    }
    await app.close()
  })

  describe('RBAC enforcement', () => {
    it('rejects unauthenticated requests with 401', async () => {
      await request(app.getHttpServer()).get(`${apiPrefix}/users`).expect(401)
    })

    it('rejects user without USERS permissions with 403 Error.Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .get(`${apiPrefix}/users`)
        .set('Authorization', `Bearer ${restrictedToken}`)
        .expect(403)

      expect(JSON.stringify(res.body)).toContain('Error.Forbidden')
    })
  })

  describe('POST /users & privilege escalation protection', () => {
    it('forbids MANAGER from creating a user with ADMIN role (403)', async () => {
      await request(app.getHttpServer())
        .post(`${apiPrefix}/users`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          email: `illegal-admin-${runId}@test.local`,
          name: 'Illegal Admin',
          phoneNumber: '0901111111',
          avatar: 'google.com',
          password: 'Password123',
          roleId: adminRoleId,
          status: UserStatus.ACTIVE,
        })
        .expect(403)
    })

    it('allows MANAGER to create a CLIENT user and strips sensitive fields', async () => {
      const res = await request(app.getHttpServer())
        .post(`${apiPrefix}/users`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          email: `managed-${runId}@test.local`,
          name: 'Managed User',
          phoneNumber: '0901234567',
          avatar: 'google.com',
          password: 'InitialPassword123',
          roleId: clientRoleId,
          status: UserStatus.ACTIVE,
        })
        .expect(201)

      const data = (res.body as { data: Record<string, unknown> }).data
      createdUserId = data.id as number
      expect(data.email).toBe(`managed-${runId}@test.local`)
      expect(data.createdById).toBe(managerUserId)
      expect(data.password).toBeUndefined()
      expect(data.totpSecret).toBeUndefined()
    })

    it('rejects duplicate email with 422 Error.UserAlreadyExists', async () => {
      const res = await request(app.getHttpServer())
        .post(`${apiPrefix}/users`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: `managed-${runId}@test.local`,
          name: 'Duplicate User',
          phoneNumber: '0901234567',
          avatar: null,
          password: 'Password123',
          roleId: clientRoleId,
          status: UserStatus.ACTIVE,
        })
        .expect(422)

      expect(JSON.stringify(res.body)).toContain('Error.UserAlreadyExists')
    })
  })

  describe('GET /users & GET /users/:userId', () => {
    it('returns paginated users with role name, stripped sensitive fields, and Google OAuth empty phoneNumber', async () => {
      const res = await request(app.getHttpServer())
        .get(`${apiPrefix}/users?page=1&limit=50`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)

      const body = (
        res.body as {
          data: {
            data: Array<Record<string, unknown>>
            totalItems: number
            page: number
            limit: number
            totalPages: number
          }
        }
      ).data

      expect(body.page).toBe(1)
      expect(body.limit).toBe(50)
      expect(body.totalItems).toBeGreaterThanOrEqual(5)

      const oauthEntry = body.data.find((u) => u.id === oauthUserId)
      expect(oauthEntry).toBeDefined()
      expect(oauthEntry?.phoneNumber).toBe('')
      expect(oauthEntry?.password).toBeUndefined()
      expect(oauthEntry?.totpSecret).toBeUndefined()
      expect(oauthEntry?.role).toEqual({ id: clientRoleId, name: RoleName.Client })
    })

    it('returns user detail matching profile shape (role + permissions)', async () => {
      const res = await request(app.getHttpServer())
        .get(`${apiPrefix}/users/${managerUserId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200)

      const data = (res.body as { data: Record<string, unknown> }).data
      expect(data.id).toBe(managerUserId)
      expect(data.password).toBeUndefined()
      expect(data.totpSecret).toBeUndefined()

      const role = data.role as { id: number; name: string; permissions: Array<Record<string, unknown>> }
      expect(role.id).toBe(managerRoleId)
      expect(role.permissions.length).toBe(5)
    })
  })

  describe('PUT /users/:userId', () => {
    it('blocks self-update with 403 Error.CannotUpdateOrDeleteYourself', async () => {
      const res = await request(app.getHttpServer())
        .put(`${apiPrefix}/users/${managerUserId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          email: `manager-${runId}@test.local`,
          name: 'Self Update Attempt',
          phoneNumber: '0900000002',
          avatar: null,
          roleId: managerRoleId,
          status: UserStatus.ACTIVE,
        })
        .expect(403)

      expect(JSON.stringify(res.body)).toContain('Error.CannotUpdateOrDeleteYourself')
    })

    it('forbids MANAGER from updating an ADMIN user or promoting a CLIENT to ADMIN', async () => {
      await request(app.getHttpServer())
        .put(`${apiPrefix}/users/${adminUserId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          email: `admin-${runId}@test.local`,
          name: 'Hacked Admin',
          phoneNumber: '0900000001',
          avatar: null,
          roleId: clientRoleId,
          status: UserStatus.ACTIVE,
        })
        .expect(403)

      await request(app.getHttpServer())
        .put(`${apiPrefix}/users/${createdUserId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          email: `managed-${runId}@test.local`,
          name: 'Promoted To Admin',
          phoneNumber: '0901234567',
          avatar: null,
          roleId: adminRoleId,
          status: UserStatus.ACTIVE,
        })
        .expect(403)
    })

    it('preserves existing password when omitted and allows login with new password when provided', async () => {
      await request(app.getHttpServer())
        .put(`${apiPrefix}/users/${createdUserId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: `managed-${runId}@test.local`,
          name: 'Updated Without Password',
          phoneNumber: '0909999999',
          avatar: null,
          roleId: clientRoleId,
          status: UserStatus.ACTIVE,
        })
        .expect(200)

      // Existing password still works and creates an active RefreshToken
      await request(app.getHttpServer())
        .post(`${apiPrefix}/auth/login`)
        .send({
          email: `managed-${runId}@test.local`,
          password: 'InitialPassword123',
        })
        .expect(200)

      const tokensBeforePasswordReset = await prismaService.refreshToken.count({
        where: { userId: createdUserId },
      })
      expect(tokensBeforePasswordReset).toBeGreaterThan(0)

      // Update with new password while status remains ACTIVE -> revokes existing RefreshTokens
      await request(app.getHttpServer())
        .put(`${apiPrefix}/users/${createdUserId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: `managed-${runId}@test.local`,
          name: 'Updated With Password',
          phoneNumber: '0909999999',
          avatar: null,
          password: 'ResetPassword456',
          roleId: clientRoleId,
          status: UserStatus.ACTIVE,
        })
        .expect(200)

      const tokensAfterPasswordReset = await prismaService.refreshToken.count({
        where: { userId: createdUserId },
      })
      expect(tokensAfterPasswordReset).toBe(0)

      await request(app.getHttpServer())
        .post(`${apiPrefix}/auth/login`)
        .send({
          email: `managed-${runId}@test.local`,
          password: 'ResetPassword456',
        })
        .expect(200)
    })

    it('revokes all RefreshTokens and blocks login when status is changed to BLOCKED', async () => {
      const tokensBefore = await prismaService.refreshToken.count({
        where: { userId: createdUserId },
      })
      expect(tokensBefore).toBeGreaterThan(0)

      await request(app.getHttpServer())
        .put(`${apiPrefix}/users/${createdUserId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: `managed-${runId}@test.local`,
          name: 'Blocked User',
          phoneNumber: '0909999999',
          avatar: null,
          roleId: clientRoleId,
          status: UserStatus.BLOCKED,
        })
        .expect(200)

      const tokensAfter = await prismaService.refreshToken.count({
        where: { userId: createdUserId },
      })
      expect(tokensAfter).toBe(0)

      const blockedLoginRes = await request(app.getHttpServer())
        .post(`${apiPrefix}/auth/login`)
        .send({
          email: `managed-${runId}@test.local`,
          password: 'ResetPassword456',
        })
        .expect(401)
      expect(JSON.stringify(blockedLoginRes.body)).toContain('Error.UserNotActive')
    })
  })

  describe('DELETE /users/:userId', () => {
    it('blocks self-delete and forbids MANAGER from deleting ADMIN', async () => {
      await request(app.getHttpServer())
        .delete(`${apiPrefix}/users/${managerUserId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(403)

      await request(app.getHttpServer())
        .delete(`${apiPrefix}/users/${adminUserId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(403)
    })

    it('soft-deletes user, revokes RefreshTokens, and hides user from detail endpoint', async () => {
      // Re-activate and login once to ensure a RefreshToken exists before delete
      await prismaService.user.update({
        where: { id: createdUserId },
        data: { status: UserStatus.ACTIVE },
      })
      await request(app.getHttpServer())
        .post(`${apiPrefix}/auth/login`)
        .send({
          email: `managed-${runId}@test.local`,
          password: 'ResetPassword456',
        })
        .expect(200)

      const deleteRes = await request(app.getHttpServer())
        .delete(`${apiPrefix}/users/${createdUserId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .expect(200)

      expect((deleteRes.body as { data: { message: string } }).data.message).toBe('User deleted successfully')

      const remainingTokens = await prismaService.refreshToken.count({
        where: { userId: createdUserId },
      })
      expect(remainingTokens).toBe(0)

      await request(app.getHttpServer())
        .get(`${apiPrefix}/users/${createdUserId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(404)
    })
  })
})
