import { NestExpressApplication } from '@nestjs/platform-express'
import { SchedulerRegistry } from '@nestjs/schedule'
import { Test, TestingModule } from '@nestjs/testing'
import { VerificationCodeType } from '@prisma/client'
import * as request from 'supertest'
import { AppModule } from 'src/app.module'
import {
  EXPIRED_AUTH_CLEANUP_JOB,
  MaintenanceService,
  PAYMENT_EXPIRY_SWEEPER_JOB,
} from 'src/modules/maintenance/maintenance.service'
import { envConfig } from 'src/shared/config/env.config'
import { MAX_REQUEST_ID_LENGTH } from 'src/shared/logger/request-context'
import { PrismaService } from 'src/shared/services/prisma.service'

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

interface ErrorResponseBody {
  statusCode: number
  message: string | string[]
  path: string
  timestamp: string
}

describe('Logging, X-Request-Id & Maintenance Cron (e2e)', () => {
  const apiPrefix = `/${envConfig.API_PREFIX}`
  let app: NestExpressApplication
  let prismaService: PrismaService
  let maintenanceService: MaintenanceService
  let schedulerRegistry: SchedulerRegistry

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile()

    app = moduleFixture.createNestApplication<NestExpressApplication>()
    app.set('trust proxy', envConfig.TRUST_PROXY)
    app.setGlobalPrefix(envConfig.API_PREFIX)
    await app.init()

    prismaService = moduleFixture.get(PrismaService)
    maintenanceService = moduleFixture.get(MaintenanceService)
    schedulerRegistry = moduleFixture.get(SchedulerRegistry)
  })

  afterAll(async () => {
    await app.close()
  })

  it('1. generates UUID X-Request-Id when absent and echoes/normalizes incoming X-Request-Id on 200 OK', async () => {
    const generatedRes = await request(app.getHttpServer()).get(`${apiPrefix}/health`).expect(200)
    expect(generatedRes.headers['x-request-id']).toMatch(UUID_V4_REGEX)

    const blankRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/health`)
      .set('X-Request-Id', '   ')
      .expect(200)
    expect(blankRes.headers['x-request-id']).toMatch(UUID_V4_REGEX)

    const echoedRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/health`)
      .set('X-Request-Id', '  client-trace-abc-123  ')
      .expect(200)
    expect(echoedRes.headers['x-request-id']).toBe('client-trace-abc-123')

    const overlongId = 'r'.repeat(MAX_REQUEST_ID_LENGTH + 40)
    const truncatedRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/health`)
      .set('X-Request-Id', overlongId)
      .expect(200)
    expect(truncatedRes.headers['x-request-id']).toBe('r'.repeat(MAX_REQUEST_ID_LENGTH))
  })

  it('2. returns X-Request-Id on 404 and 401 errors while keeping HttpExceptionFilter JSON body keys unchanged', async () => {
    const notFoundGenerated = await request(app.getHttpServer())
      .get(`${apiPrefix}/non-existent-route-for-request-id-check`)
      .expect(404)

    expect(notFoundGenerated.headers['x-request-id']).toMatch(UUID_V4_REGEX)
    const notFoundBody = notFoundGenerated.body as ErrorResponseBody
    expect(Object.keys(notFoundBody).sort()).toEqual(['message', 'path', 'statusCode', 'timestamp'])
    expect(notFoundBody.statusCode).toBe(404)

    const notFoundEchoed = await request(app.getHttpServer())
      .get(`${apiPrefix}/non-existent-route-for-request-id-check`)
      .set('X-Request-Id', 'trace-404-err')
      .expect(404)
    expect(notFoundEchoed.headers['x-request-id']).toBe('trace-404-err')

    const unauthorizedEchoed = await request(app.getHttpServer())
      .get(`${apiPrefix}/profile`)
      .set('X-Request-Id', 'trace-401-err')
      .expect(401)

    expect(unauthorizedEchoed.headers['x-request-id']).toBe('trace-401-err')
    const unauthBody = unauthorizedEchoed.body as ErrorResponseBody
    expect(Object.keys(unauthBody).sort()).toEqual(['message', 'path', 'statusCode', 'timestamp'])
    expect(unauthBody.statusCode).toBe(401)
  })

  it('3. registers both maintenance cron jobs and cleans only expired VerificationCode rows via PostgreSQL UTC clock', async () => {
    expect(schedulerRegistry.doesExist('cron', PAYMENT_EXPIRY_SWEEPER_JOB)).toBe(true)
    expect(schedulerRegistry.doesExist('cron', EXPIRED_AUTH_CLEANUP_JOB)).toBe(true)

    const runId = Date.now()
    const expiredEmail = `expired-cron-${runId}@e2e.local`
    const activeEmail = `active-cron-${runId}@e2e.local`

    try {
      await prismaService.verificationCode.createMany({
        data: [
          {
            email: expiredEmail,
            code: '111111',
            type: VerificationCodeType.REGISTER,
            expiresAt: new Date(Date.now() - 60_000),
          },
          {
            email: activeEmail,
            code: '222222',
            type: VerificationCodeType.REGISTER,
            expiresAt: new Date(Date.now() + 600_000),
          },
        ],
      })

      await maintenanceService.handleExpiredAuthCleanup()

      const [expiredRow, activeRow] = await Promise.all([
        prismaService.verificationCode.findUnique({
          where: { email_type: { email: expiredEmail, type: VerificationCodeType.REGISTER } },
        }),
        prismaService.verificationCode.findUnique({
          where: { email_type: { email: activeEmail, type: VerificationCodeType.REGISTER } },
        }),
      ])

      expect(expiredRow).toBeNull()
      expect(activeRow).not.toBeNull()
    } finally {
      await prismaService.verificationCode.deleteMany({
        where: { email: { in: [expiredEmail, activeEmail] } },
      })
    }
  })
})
