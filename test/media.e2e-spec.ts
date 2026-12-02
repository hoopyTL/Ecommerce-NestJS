import { INestApplication } from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'
import * as fs from 'fs'
import * as path from 'path'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from 'src/app.module'
import { envConfig } from 'src/shared/config/env.config'
import { MAX_FILE_SIZE, UPLOAD_DIR } from 'src/shared/constants/media.constant'
import { S3Service } from 'src/shared/services/s3.service'
import { TokenService } from 'src/shared/services/token.service'

describe('Media Module (e2e)', () => {
  const apiPrefix = `/${envConfig.API_PREFIX}`
  let app: INestApplication<App>
  let accessToken: string

  const mockS3Service = {
    isConfigured: jest.fn<boolean, []>(),
    uploadFile: jest.fn<Promise<string>, [{ key: string; body: Buffer; contentType: string }]>(),
    createPresignedPutUrl: jest.fn<
      Promise<string>,
      [{ key: string; contentType: string; contentLength: number; expiresIn?: number }]
    >(),
  }

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(S3Service)
      .useValue(mockS3Service)
      .compile()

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

  beforeEach(() => {
    jest.clearAllMocks()
    // Mặc định mô phỏng môi trường chưa cấu hình S3 (không phụ thuộc .env thật)
    mockS3Service.isConfigured.mockReturnValue(false)
  })

  afterAll(async () => {
    await app.close()
  })

  describe('Local Storage & Fallback (Chặng 1)', () => {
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

    it('upload PNG thành công (fallback local) -> GET static trả 200 đúng binary -> xóa file test sau khi xong', async () => {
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

  describe('AWS S3 & Presigned URL (Chặng 2)', () => {
    it('trả 503 Error.S3NotConfigured khi chưa cấu hình S3', async () => {
      mockS3Service.isConfigured.mockReturnValue(false)

      const res = await request(app.getHttpServer())
        .post(`${apiPrefix}/media/images/upload/presigned-url`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ filename: 'avatar.png', filesize: 102400 })
        .expect(503)

      expect(JSON.stringify(res.body)).toContain('Error.S3NotConfigured')
      expect(mockS3Service.createPresignedPutUrl).not.toHaveBeenCalled()
    })

    it('trả { presignedUrl, url } và truyền đúng ContentLength khi S3 đã cấu hình', async () => {
      const signedUrl =
        'https://vendora-ecommerce.s3.ap-southeast-1.amazonaws.com/images/test-uuid.png?X-Amz-Expires=60&X-Amz-Signature=mock'
      mockS3Service.isConfigured.mockReturnValue(true)
      mockS3Service.createPresignedPutUrl.mockResolvedValue(signedUrl)

      const res = await request(app.getHttpServer())
        .post(`${apiPrefix}/media/images/upload/presigned-url`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ filename: 'avatar.png', filesize: 102400 })
        .expect(201)

      const data = (res.body as { data: { presignedUrl: string; url: string } }).data
      expect(data).toEqual({
        presignedUrl: signedUrl,
        url: 'https://vendora-ecommerce.s3.ap-southeast-1.amazonaws.com/images/test-uuid.png',
      })
      expect(mockS3Service.createPresignedPutUrl).toHaveBeenCalledTimes(1)
      expect(mockS3Service.createPresignedPutUrl.mock.calls[0][0]).toMatchObject({
        contentType: 'image/png',
        contentLength: 102400,
        expiresIn: 60,
      })
    })

    it('chặn thiếu JWT (401), đuôi evil.html (400) và filesize > 5MB (400) mà không gọi S3', async () => {
      mockS3Service.isConfigured.mockReturnValue(true)

      await request(app.getHttpServer())
        .post(`${apiPrefix}/media/images/upload/presigned-url`)
        .send({ filename: 'avatar.png', filesize: 102400 })
        .expect(401)

      await request(app.getHttpServer())
        .post(`${apiPrefix}/media/images/upload/presigned-url`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ filename: 'evil.html', filesize: 1024 })
        .expect(400)

      await request(app.getHttpServer())
        .post(`${apiPrefix}/media/images/upload/presigned-url`)
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ filename: 'huge.png', filesize: MAX_FILE_SIZE + 1 })
        .expect(400)

      expect(mockS3Service.createPresignedPutUrl).not.toHaveBeenCalled()
    })
  })
})
