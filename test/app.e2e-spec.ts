import { INestApplication } from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from './../src/app.module'
import { PrismaService } from './../src/shared/services/prisma.service'

describe('AppController (e2e)', () => {
  let app: INestApplication<App>
  let prismaService: PrismaService

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile()

    app = moduleFixture.createNestApplication()
    prismaService = moduleFixture.get(PrismaService)
    await app.init()
  })

  afterEach(async () => {
    jest.restoreAllMocks()
    await app.close()
  })

  it('/health (GET)', () => {
    return request(app.getHttpServer())
      .get('/health')
      .expect(200)
      .expect((res) => {
        const body = res.body as {
          statusCode: number
          message: string
          data: { status: string }
        }
        expect(body.statusCode).toBe(200)
        expect(body.message).toBe('API is healthy')
        expect(body.data.status).toBe('ok')
      })
  })

  it('/health/ready (GET) returns 200 when PostgreSQL is reachable', () => {
    return request(app.getHttpServer())
      .get('/health/ready')
      .expect(200)
      .expect((res) => {
        const body = res.body as {
          statusCode: number
          message: string
          data: {
            status: 'ok' | 'degraded'
            checks: {
              postgres: { status: string; latencyMs?: number }
              redis: { status: string; latencyMs?: number }
            }
          }
        }
        expect(body.statusCode).toBe(200)
        expect(body.message).toBe('API is ready')
        expect(['ok', 'degraded']).toContain(body.data.status)
        expect(body.data.checks.postgres.status).toBe('up')
        expect(['up', 'disabled']).toContain(body.data.checks.redis.status)
      })
  })

  it('/health/ready (GET) returns 503 without leaking secrets when PostgreSQL is unreachable', () => {
    jest
      .spyOn(prismaService, '$queryRaw')
      .mockRejectedValueOnce(new Error('postgresql://postgres:secret-db-pass@internal-db:5432/prod refused'))

    return request(app.getHttpServer())
      .get('/health/ready')
      .expect(503)
      .expect((res) => {
        const body = res.body as {
          statusCode: number
          message: string
          path: string
        }
        expect(body.statusCode).toBe(503)
        expect(body.message).toBe('Service not ready: PostgreSQL unavailable')
        expect(body.path).toBe('/health/ready')
        expect(JSON.stringify(body)).not.toContain('secret-db-pass')
        expect(JSON.stringify(body)).not.toContain('internal-db')
      })
  })
})
