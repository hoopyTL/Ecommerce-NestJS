import { INestApplication } from '@nestjs/common'
import { DiscoveryModule, DiscoveryService, MetadataScanner } from '@nestjs/core'
import { Test, TestingModule } from '@nestjs/testing'
import { UserStatus } from '@prisma/client'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from 'src/app.module'
import { envConfig } from 'src/shared/config/env.config'
import { HTTPMethod } from 'src/shared/constants/http-method.constant'
import { RoleName } from 'src/shared/constants/role.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'
import { TokenService } from 'src/shared/services/token.service'
import { collectProtectedRoutes, syncPermissions } from '../scripts/sync-permissions'

describe('RBAC Permission Guard (e2e)', () => {
  const runId = `rbac_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const apiPrefix = `/${envConfig.API_PREFIX.replace(/^\/+|\/+$/g, '')}`

  let app: INestApplication<App>
  let prismaService: PrismaService
  let rbacCacheService: RbacCacheService
  let tokenService: TokenService

  let adminRoleId: number
  let clientRoleId: number
  let staffRoleId: number
  let staffUserId: number
  let tempAdminUserId: number

  let listRolesPermId: number
  let detailRolePermId: number

  let staffAccessToken: string
  let adminAccessToken: string

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    }).compile()

    app = moduleFixture.createNestApplication()
    app.setGlobalPrefix(envConfig.API_PREFIX)
    await app.init()

    prismaService = app.get(PrismaService)
    rbacCacheService = app.get(RbacCacheService)
    tokenService = app.get(TokenService)

    const discoveryService = app.get(DiscoveryService)
    const metadataScanner = app.get(MetadataScanner)
    const routes = collectProtectedRoutes(discoveryService, metadataScanner, envConfig.API_PREFIX)
    await syncPermissions(prismaService, routes)

    const [adminRole, clientRole, listRolesPerm, detailRolePerm] = await Promise.all([
      prismaService.role.findFirstOrThrow({
        where: { name: RoleName.Admin, isActive: true, deletedAt: null },
      }),
      prismaService.role.findFirstOrThrow({
        where: { name: RoleName.Client, isActive: true, deletedAt: null },
      }),
      prismaService.permission.findFirstOrThrow({
        where: { path: `${apiPrefix}/roles`, method: HTTPMethod.GET, deletedAt: null },
      }),
      prismaService.permission.findFirstOrThrow({
        where: { path: `${apiPrefix}/roles/:roleId`, method: HTTPMethod.GET, deletedAt: null },
      }),
    ])

    adminRoleId = adminRole.id
    clientRoleId = clientRole.id
    listRolesPermId = listRolesPerm.id
    detailRolePermId = detailRolePerm.id

    const staffRole = await prismaService.role.create({
      data: {
        name: `__TEST_RBAC_STAFF_${runId}`,
        description: 'Temporary staff role with GET /roles only',
        isActive: true,
        permissions: {
          connect: [{ id: listRolesPermId }],
        },
      },
    })
    staffRoleId = staffRole.id

    const [staffUser, tempAdminUser] = await Promise.all([
      prismaService.user.create({
        data: {
          email: `staff-${runId}@test.local`,
          name: 'RBAC Staff User',
          password: 'hashed-password-placeholder',
          phoneNumber: '0900000001',
          roleId: staffRoleId,
          status: UserStatus.ACTIVE,
        },
      }),
      prismaService.user.create({
        data: {
          email: `admin-${runId}@test.local`,
          name: 'RBAC Admin User',
          password: 'hashed-password-placeholder',
          phoneNumber: '0900000002',
          roleId: adminRoleId,
          status: UserStatus.ACTIVE,
        },
      }),
    ])

    staffUserId = staffUser.id
    tempAdminUserId = tempAdminUser.id

    ;[staffAccessToken, adminAccessToken] = await Promise.all([
      tokenService.signAccessToken({
        userId: staffUserId,
        deviceId: 1,
        roleId: staffRoleId,
        roleName: staffRole.name,
      }),
      tokenService.signAccessToken({
        userId: tempAdminUserId,
        deviceId: 2,
        roleId: adminRoleId,
        roleName: RoleName.Admin,
      }),
    ])
  })

  afterAll(async () => {
    await Promise.all([
      rbacCacheService.invalidateUsers([staffUserId, tempAdminUserId]),
      rbacCacheService.invalidateRole(staffRoleId),
    ])
    await prismaService.user.deleteMany({
      where: { id: { in: [staffUserId, tempAdminUserId] } },
    })
    await prismaService.role.deleteMany({
      where: { id: staffRoleId },
    })
    await app.close()
  })

  it('allows public health endpoint without authentication', async () => {
    const res = await request(app.getHttpServer()).get(`${apiPrefix}/health`).expect(200)
    const body = res.body as { statusCode: number; data: { status: string } }
    expect(body.statusCode).toBe(200)
    expect(body.data.status).toBe('ok')
  })

  it('requires JWT on @SkipPermission() personal route and allows authenticated user without DB permission', async () => {
    await request(app.getHttpServer()).post(`${apiPrefix}/auth/2fa/setup`).expect(401)

    await request(app.getHttpServer())
      .post(`${apiPrefix}/auth/2fa/setup`)
      .set('Authorization', `Bearer ${staffAccessToken}`)
      .expect(200)
  })

  it('allows assigned list route and blocks detail, update, and HEAD on restricted role', async () => {
    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('Authorization', `Bearer ${staffAccessToken}`)
      .expect(200)

    const detailRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/roles/${staffRoleId}`)
      .set('Authorization', `Bearer ${staffAccessToken}`)
      .expect(403)
    expect((detailRes.body as { message: string }).message).toBe('Error.Forbidden')

    const updateRes = await request(app.getHttpServer())
      .put(`${apiPrefix}/roles/${staffRoleId}`)
      .set('Authorization', `Bearer ${staffAccessToken}`)
      .send({ name: `__TEST_RBAC_STAFF_${runId}`, permissionIds: [] })
      .expect(403)
    expect((updateRes.body as { message: string }).message).toBe('Error.Forbidden')

    await request(app.getHttpServer())
      .head(`${apiPrefix}/roles`)
      .set('Authorization', `Bearer ${staffAccessToken}`)
      .expect(403)
  })

  it('applies permission grant and revocation immediately with the same JWT', async () => {
    await prismaService.role.update({
      where: { id: staffRoleId },
      data: { permissions: { connect: [{ id: detailRolePermId }] } },
    })
    await rbacCacheService.invalidateRole(staffRoleId)

    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles/${staffRoleId}`)
      .set('Authorization', `Bearer ${staffAccessToken}`)
      .expect(200)

    await prismaService.role.update({
      where: { id: staffRoleId },
      data: { permissions: { disconnect: [{ id: detailRolePermId }] } },
    })
    await rbacCacheService.invalidateRole(staffRoleId)

    const revokedRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/roles/${staffRoleId}`)
      .set('Authorization', `Bearer ${staffAccessToken}`)
      .expect(403)
    expect((revokedRes.body as { message: string }).message).toBe('Error.Forbidden')
  })

  it('allows synced ADMIN user and immediately blocks when role changes or is deactivated', async () => {
    await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .expect(200)

    const adminDetailRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/roles/${adminRoleId}`)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .expect(200)

    const adminDetailBody = adminDetailRes.body as { data: { permissions: Array<{ id: number }> } }
    expect(adminDetailBody.data.permissions.length).toBeGreaterThanOrEqual(15)

    // Downgrade ADMIN user to CLIENT -> old ADMIN JWT must be rejected immediately
    await prismaService.user.update({
      where: { id: tempAdminUserId },
      data: { roleId: clientRoleId },
    })
    await rbacCacheService.invalidateUser(tempAdminUserId)

    const downgradedRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('Authorization', `Bearer ${adminAccessToken}`)
      .expect(403)
    expect((downgradedRes.body as { message: string }).message).toBe('Error.Forbidden')

    // Deactivate staff role -> old staff JWT must be rejected immediately
    await prismaService.role.update({
      where: { id: staffRoleId },
      data: { isActive: false },
    })
    await rbacCacheService.invalidateRole(staffRoleId)

    const inactiveRoleRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/roles`)
      .set('Authorization', `Bearer ${staffAccessToken}`)
      .expect(403)
    expect((inactiveRoleRes.body as { message: string }).message).toBe('Error.Forbidden')
  })
})
