import { INestApplication } from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'
import { HTTPMethod, UserStatus } from '@prisma/client'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from 'src/app.module'
import { envConfig } from 'src/shared/config/env.config'
import { HashingService } from 'src/shared/services/hashing.service'
import { PrismaService } from 'src/shared/services/prisma.service'
import { TokenService } from 'src/shared/services/token.service'

describe('Profile Module (e2e)', () => {
  const runId = `profile_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const apiPrefix = `/${envConfig.API_PREFIX.replace(/^\/+|\/+$/g, '')}`

  let app: INestApplication<App>
  let prismaService: PrismaService
  let hashingService: HashingService
  let tokenService: TokenService

  let testRoleId: number
  let activePermissionId: number
  let deletedPermissionId: number
  let userId: number
  let oauthUserId: number
  let userAccessToken: string
  let oauthAccessToken: string

  const userEmail = `profile-${runId}@test.local`
  const initialPassword = 'OldPassword123'
  const newPassword = 'NewPassword456'

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile()

    app = moduleFixture.createNestApplication()
    app.setGlobalPrefix(envConfig.API_PREFIX)
    await app.init()

    prismaService = app.get(PrismaService)
    hashingService = app.get(HashingService)
    tokenService = app.get(TokenService)

    const [activePermission, deletedPermission] = await Promise.all([
      prismaService.permission.create({
        data: {
          name: `Active Permission ${runId}`,
          description: 'Should appear in profile response',
          path: `/api/v1/__test-profile-active-${runId}`,
          method: HTTPMethod.GET,
          module: 'TEST_PROFILE',
        },
      }),
      prismaService.permission.create({
        data: {
          name: `Deleted Permission ${runId}`,
          description: 'Should be excluded from profile response',
          path: `/api/v1/__test-profile-deleted-${runId}`,
          method: HTTPMethod.POST,
          module: 'TEST_PROFILE',
          deletedAt: new Date(),
        },
      }),
    ])

    activePermissionId = activePermission.id
    deletedPermissionId = deletedPermission.id

    const testRole = await prismaService.role.create({
      data: {
        name: `__TEST_PROFILE_ROLE_${runId}`,
        description: 'Temporary role for profile e2e',
        isActive: true,
        permissions: {
          connect: [{ id: activePermissionId }, { id: deletedPermissionId }],
        },
      },
    })
    testRoleId = testRole.id

    const hashedPassword = await hashingService.hash(initialPassword)

    const [user, oauthUser] = await Promise.all([
      prismaService.user.create({
        data: {
          email: userEmail,
          name: 'Profile Test User',
          password: hashedPassword,
          phoneNumber: '0901234567',
          avatar: 'https://example.com/initial.png',
          totpSecret: null,
          roleId: testRoleId,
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
          totpSecret: 'SUPER_SECRET_TOTP',
          roleId: testRoleId,
          status: UserStatus.ACTIVE,
        },
      }),
    ])

    userId = user.id
    oauthUserId = oauthUser.id

    ;[userAccessToken, oauthAccessToken] = await Promise.all([
      tokenService.signAccessToken({
        userId,
        deviceId: 1,
        roleId: testRoleId,
        roleName: testRole.name,
      }),
      tokenService.signAccessToken({
        userId: oauthUserId,
        deviceId: 2,
        roleId: testRoleId,
        roleName: testRole.name,
      }),
    ])
  })

  afterAll(async () => {
    const userIds = [userId, oauthUserId].filter(Boolean)
    if (userIds.length > 0) {
      await prismaService.refreshToken.deleteMany({ where: { userId: { in: userIds } } })
      await prismaService.device.deleteMany({ where: { userId: { in: userIds } } })
      await prismaService.user.deleteMany({ where: { id: { in: userIds } } })
    }
    if (testRoleId) {
      await prismaService.role.deleteMany({ where: { id: testRoleId } })
    }
    const permIds = [activePermissionId, deletedPermissionId].filter(Boolean)
    if (permIds.length > 0) {
      await prismaService.permission.deleteMany({ where: { id: { in: permIds } } })
    }
    await app.close()
  })

  describe('GET /profile', () => {
    it('rejects requests without Bearer token with 401', async () => {
      await request(app.getHttpServer()).get(`${apiPrefix}/profile`).expect(401)
    })

    it('returns active user profile with stripped sensitive fields and lightweight role permissions', async () => {
      const res = await request(app.getHttpServer())
        .get(`${apiPrefix}/profile`)
        .set('Authorization', `Bearer ${userAccessToken}`)
        .expect(200)

      const data = (res.body as { data: Record<string, unknown> }).data
      expect(data.id).toBe(userId)
      expect(data.email).toBe(userEmail)
      expect(data.name).toBe('Profile Test User')
      expect(data.password).toBeUndefined()
      expect(data.totpSecret).toBeUndefined()

      const role = data.role as {
        id: number
        name: string
        description?: unknown
        permissions: Array<Record<string, unknown>>
      }
      expect(role).toEqual({
        id: testRoleId,
        name: `__TEST_PROFILE_ROLE_${runId}`,
        permissions: [
          {
            id: activePermissionId,
            name: `Active Permission ${runId}`,
            module: 'TEST_PROFILE',
            path: `/api/v1/__test-profile-active-${runId}`,
            method: HTTPMethod.GET,
          },
        ],
      })
      expect(role.description).toBeUndefined()
    })

    it('serializes Google OAuth user with empty phoneNumber and strips totpSecret', async () => {
      const res = await request(app.getHttpServer())
        .get(`${apiPrefix}/profile`)
        .set('Authorization', `Bearer ${oauthAccessToken}`)
        .expect(200)

      const data = (res.body as { data: Record<string, unknown> }).data
      expect(data.id).toBe(oauthUserId)
      expect(data.phoneNumber).toBe('')
      expect(data.password).toBeUndefined()
      expect(data.totpSecret).toBeUndefined()
    })
  })

  describe('PUT /profile', () => {
    it('updates name, phoneNumber, avatar and returns sanitized user', async () => {
      const res = await request(app.getHttpServer())
        .put(`${apiPrefix}/profile`)
        .set('Authorization', `Bearer ${userAccessToken}`)
        .send({
          name: 'Updated Profile Name',
          phoneNumber: '0987654321',
          avatar: 'https://example.com/updated.png',
        })
        .expect(200)

      const data = (res.body as { data: Record<string, unknown> }).data
      expect(data.name).toBe('Updated Profile Name')
      expect(data.phoneNumber).toBe('0987654321')
      expect(data.avatar).toBe('https://example.com/updated.png')
      expect(data.updatedById).toBe(userId)
      expect(data.password).toBeUndefined()
      expect(data.totpSecret).toBeUndefined()
    })

    it('rejects unknown fields due to strict schema validation with 400', async () => {
      await request(app.getHttpServer())
        .put(`${apiPrefix}/profile`)
        .set('Authorization', `Bearer ${userAccessToken}`)
        .send({
          name: 'Hacker',
          phoneNumber: '0987654321',
          avatar: null,
          roleId: 1,
        })
        .expect(400)
    })

    it('rejects phoneNumber shorter than 9 characters with 400', async () => {
      await request(app.getHttpServer())
        .put(`${apiPrefix}/profile`)
        .set('Authorization', `Bearer ${userAccessToken}`)
        .send({
          name: 'Valid Name',
          phoneNumber: '12345',
          avatar: null,
        })
        .expect(400)
    })
  })

  describe('PUT /profile/change-password', () => {
    it('rejects mismatched confirmNewPassword with 400', async () => {
      const res = await request(app.getHttpServer())
        .put(`${apiPrefix}/profile/change-password`)
        .set('Authorization', `Bearer ${userAccessToken}`)
        .send({
          password: initialPassword,
          newPassword,
          confirmNewPassword: 'DifferentPassword789',
        })
        .expect(400)

      expect(JSON.stringify(res.body)).toContain('Error.PasswordDoNotMatch')
    })

    it('rejects wrong current password with 422 Error.InvalidPassword', async () => {
      const res = await request(app.getHttpServer())
        .put(`${apiPrefix}/profile/change-password`)
        .set('Authorization', `Bearer ${userAccessToken}`)
        .send({
          password: 'WrongCurrentPassword',
          newPassword,
          confirmNewPassword: newPassword,
        })
        .expect(422)

      expect(JSON.stringify(res.body)).toContain('Error.InvalidPassword')
    })

    it('changes password and allows logging in with the new password', async () => {
      const changeRes = await request(app.getHttpServer())
        .put(`${apiPrefix}/profile/change-password`)
        .set('Authorization', `Bearer ${userAccessToken}`)
        .send({
          password: initialPassword,
          newPassword,
          confirmNewPassword: newPassword,
        })
        .expect(200)

      expect((changeRes.body as { data: { message: string } }).data.message).toBe('Password changed successfully')

      const loginRes = await request(app.getHttpServer())
        .post(`${apiPrefix}/auth/login`)
        .send({
          email: userEmail,
          password: newPassword,
        })
        .expect(200)

      const loginData = (loginRes.body as { data: { accessToken: string } }).data
      expect(typeof loginData.accessToken).toBe('string')
    })
  })

  describe('Account status enforcement', () => {
    it('returns 401 Error.UserNotActive immediately when user becomes BLOCKED', async () => {
      await prismaService.user.update({
        where: { id: userId },
        data: { status: UserStatus.BLOCKED },
      })

      try {
        const getRes = await request(app.getHttpServer())
          .get(`${apiPrefix}/profile`)
          .set('Authorization', `Bearer ${userAccessToken}`)
          .expect(401)
        expect(JSON.stringify(getRes.body)).toContain('Error.UserNotActive')

        await request(app.getHttpServer())
          .put(`${apiPrefix}/profile`)
          .set('Authorization', `Bearer ${userAccessToken}`)
          .send({
            name: 'Should Fail',
            phoneNumber: '0987654321',
            avatar: null,
          })
          .expect(401)

        await request(app.getHttpServer())
          .put(`${apiPrefix}/profile/change-password`)
          .set('Authorization', `Bearer ${userAccessToken}`)
          .send({
            password: newPassword,
            newPassword: 'AnotherPassword789',
            confirmNewPassword: 'AnotherPassword789',
          })
          .expect(401)
      } finally {
        await prismaService.user.update({
          where: { id: userId },
          data: { status: UserStatus.ACTIVE },
        })
      }
    })
  })
})
