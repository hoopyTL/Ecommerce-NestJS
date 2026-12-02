import { BadRequestException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common'
import * as fs from 'fs'
import { envConfig } from 'src/shared/config/env.config'
import { NotFoundRecordException } from 'src/shared/error'
import { S3Service } from 'src/shared/services/s3.service'
import { MediaService } from './media.service'

describe('MediaService', () => {
  let service: MediaService
  let s3Service: jest.Mocked<S3Service>

  const createFakeFile = (overrides: Partial<Express.Multer.File> = {}): Express.Multer.File =>
    ({
      originalname: 'anh.png',
      mimetype: 'image/png',
      size: 100,
      buffer: Buffer.from('png'),
      ...overrides,
    }) as Express.Multer.File

  beforeEach(() => {
    s3Service = {
      isConfigured: jest.fn().mockReturnValue(false),
      uploadFile: jest.fn(),
      createPresignedPutUrl: jest.fn(),
    } as unknown as jest.Mocked<S3Service>

    service = new MediaService(s3Service)
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  describe('uploadFiles', () => {
    it('ném BadRequestException khi mảng files rỗng', async () => {
      await expect(service.uploadFiles([])).rejects.toThrow(BadRequestException)
    })

    it('ném UnprocessableEntityException khi batch chứa file .txt và không ghi file rác', async () => {
      const writeFileSpy = jest.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined)
      const fakePng = createFakeFile({ originalname: 'anh.png', mimetype: 'image/png' })
      const fakeTxt = createFakeFile({ originalname: 'anh.txt', mimetype: 'text/plain' })

      await expect(service.uploadFiles([fakePng, fakeTxt])).rejects.toThrow(UnprocessableEntityException)
      expect(writeFileSpy).not.toHaveBeenCalled()
      expect(s3Service.uploadFile.mock.calls.length).toBe(0)
    })

    it('fallback ghi file local và trả về danh sách url khi chưa cấu hình S3', async () => {
      const writeFileSpy = jest.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined)
      const fakePng = createFakeFile()

      const result = await service.uploadFiles([fakePng])

      expect(writeFileSpy).toHaveBeenCalledTimes(1)
      expect(s3Service.uploadFile.mock.calls.length).toBe(0)
      expect(result).toHaveLength(1)
      expect(result[0].url.startsWith(`${envConfig.PREFIX_STATIC_ENDPOINT}/`)).toBe(true)
      expect(result[0].url).toMatch(/\.png$/)
    })

    it('đẩy thẳng Buffer lên S3 và không ghi file local khi đã cấu hình S3', async () => {
      const writeFileSpy = jest.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined)
      s3Service.isConfigured.mockReturnValue(true)
      s3Service.uploadFile.mockResolvedValue(
        'https://vendora-ecommerce.s3.ap-southeast-1.amazonaws.com/images/mock.png',
      )
      const fakePng = createFakeFile()

      const result = await service.uploadFiles([fakePng])

      expect(writeFileSpy).not.toHaveBeenCalled()
      expect(s3Service.uploadFile.mock.calls.length).toBe(1)
      expect(s3Service.uploadFile.mock.calls[0][0]).toMatchObject({
        body: fakePng.buffer,
        contentType: 'image/png',
      })
      expect(s3Service.uploadFile.mock.calls[0][0].key).toMatch(/^images\/[0-9a-f-]+\.png$/)
      expect(result).toEqual([{ url: 'https://vendora-ecommerce.s3.ap-southeast-1.amazonaws.com/images/mock.png' }])
    })
  })

  describe('getPresignedUrl', () => {
    it('trả về { presignedUrl, url } và truyền đúng ContentLength khi hợp lệ', async () => {
      s3Service.isConfigured.mockReturnValue(true)
      const mockSignedUrl =
        'https://vendora-ecommerce.s3.ap-southeast-1.amazonaws.com/images/uuid.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=60'
      s3Service.createPresignedPutUrl.mockResolvedValue(mockSignedUrl)

      const result = await service.getPresignedUrl({ filename: 'avatar.png', filesize: 102400 })

      expect(s3Service.createPresignedPutUrl.mock.calls.length).toBe(1)
      expect(s3Service.createPresignedPutUrl.mock.calls[0][0]).toMatchObject({
        contentType: 'image/png',
        contentLength: 102400,
        expiresIn: 60,
      })
      expect(s3Service.createPresignedPutUrl.mock.calls[0][0].key).toMatch(/^images\/[0-9a-f-]+\.png$/)
      expect(result).toEqual({
        presignedUrl: mockSignedUrl,
        url: 'https://vendora-ecommerce.s3.ap-southeast-1.amazonaws.com/images/uuid.png',
      })
    })

    it('ném ServiceUnavailableException (503) khi chưa cấu hình S3', async () => {
      s3Service.isConfigured.mockReturnValue(false)

      await expect(service.getPresignedUrl({ filename: 'avatar.png', filesize: 102400 })).rejects.toThrow(
        ServiceUnavailableException,
      )
      expect(s3Service.createPresignedPutUrl.mock.calls.length).toBe(0)
    })

    it('ném UnprocessableEntityException khi mime.lookup không thuộc danh sách ảnh và không gọi S3', async () => {
      s3Service.isConfigured.mockReturnValue(true)

      await expect(service.getPresignedUrl({ filename: 'evil.html', filesize: 1024 })).rejects.toThrow(
        UnprocessableEntityException,
      )
      expect(s3Service.createPresignedPutUrl.mock.calls.length).toBe(0)
    })
  })

  describe('resolveStaticFilePath', () => {
    it('ném NotFoundRecordException khi filename chứa ".." (path traversal)', async () => {
      await expect(service.resolveStaticFilePath('../.env')).rejects.toBe(NotFoundRecordException)
    })
  })
})
