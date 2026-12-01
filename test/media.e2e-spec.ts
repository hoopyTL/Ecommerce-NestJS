import { INestApplication } from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'
import * as fs from 'fs'
import * as path from 'path'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from 'src/app.module'
import { envConfig } from 'src/shared/config/env.config'
import { UPLOAD_DIR } from 'src/shared/constants/media.constant'
import { TokenService } from 'src/shared/services/token.service'

describe('Media Module (e2e)', () => {
  const apiPrefix = `/${envConfig.API_PREFIX}`
  let app: INestApplication<App>
  let accessToken: string

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile()

    app = moduleFixture.createNestApplication()
    app.setGlobalPrefix(envConfig.API_PREFIX)
    await app.init()

    const tokenService = app.get(TokenService)
    accessToken = await tokenService.signAccessToken({
      userId: 1,
      deviceId: 1,
      roleId: 1,
      roleName: 'CLIENT',
    })
  })

  afterAll(async () => {
    await app.close()
  })

  it('từ chối batch lẫn file .txt (422) và không tạo file rác trong upload/', async () => {
    const filesBefore = fs.readdirSync(UPLOAD_DIR)

    const res = await request(app.getHttpServer())
      .post(`${apiPrefix}/media/images/upload`)
      .set('Authorization', `Bearer ${accessToken}`)
      .attach('files', Buffer.from('png'), { filename: 'ok.png', contentType: 'image/png' })
      .attach('files', Buffer.from('txt'), { filename: 'bad.txt', contentType: 'text/plain' })

    expect(res.status).toBe(422)
    expect(fs.readdirSync(UPLOAD_DIR)).toEqual(filesBefore)
  })

  it('upload PNG thành công -> GET static trả 200 đúng binary -> xóa file test sau khi xong', async () => {
    const pngBuffer = Buffer.from('fake-png-binary')

    const uploadRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/media/images/upload`)
      .set('Authorization', `Bearer ${accessToken}`)
      .attach('files', pngBuffer, { filename: 'sample.png', contentType: 'image/png' })
      .expect(201)

    const body = uploadRes.body as { data: Array<{ url: string }> }
    const url = body.data[0].url
    const filename = url.split('/').pop()!

    try {
      const getRes = await request(app.getHttpServer()).get(`${apiPrefix}/media/static/${filename}`).expect(200)
      expect(getRes.body).toEqual(pngBuffer)
    } finally {
      await fs.promises.unlink(path.join(UPLOAD_DIR, filename)).catch(() => undefined)
    }
  })

  it('chặn path traversal và file không tồn tại bằng 404', async () => {
    await request(app.getHttpServer()).get(`${apiPrefix}/media/static/..%2Fpackage.json`).expect(404)
    await request(app.getHttpServer()).get(`${apiPrefix}/media/static/khong-ton-tai.png`).expect(404)
  })
})
