import { BadRequestException, UnprocessableEntityException } from '@nestjs/common'
import { NotFoundRecordException } from 'src/shared/error'
import { MediaService } from './media.service'
import * as fs from 'fs'
import { envConfig } from 'src/shared/config/env.config'

describe('MediaService', () => {
  let service: MediaService

  beforeEach(() => {
    service = new MediaService()
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  describe('uploadFiles', () => {
    it('ném BadRequestException khi mảng files rỗng', async () => {
      // Arrange
      const files: Array<Express.Multer.File> = []

      // Act & Assert
      await expect(service.uploadFiles(files)).rejects.toThrow(BadRequestException)
    })

    it('ném UnprocessableEntityException khi batch chứa file .txt', async () => {
      const writeFileSpy = jest.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined)

      // Tạo 1 file giả hợp lệ (.png) và 1 file giả sai (.txt)
      const fakePng = {
        originalname: 'anh.png',
        mimetype: 'image/png',
        size: 100,
        buffer: Buffer.from('png'),
      } as Express.Multer.File

      const fakeTxt = {
        originalname: 'anh.txt',
        mimetype: 'text/plain',
        size: 100,
        buffer: Buffer.from('txt'),
      } as Express.Multer.File

      // Gọi service.uploadFiles([fakePng, fakeTxt]) và assert ném UnprocessableEntityException
      await expect(service.uploadFiles([fakePng, fakeTxt])).rejects.toThrow(UnprocessableEntityException)
      // Đảm bảo fakePng không ghi ra đĩa
      expect(writeFileSpy).not.toHaveBeenCalled()
    })

    it('ghi file và trả về danh sách url khi batch hợp lệ', async () => {
      // Arrange
      const writeFileSpy = jest.spyOn(fs.promises, 'writeFile').mockResolvedValue(undefined)
      const fakePng = {
        originalname: 'anh.png',
        mimetype: 'image/png',
        size: 100,
        buffer: Buffer.from('png'),
      } as Express.Multer.File

      // Act
      const result = await service.uploadFiles([fakePng])

      // Assert

      expect(writeFileSpy).toHaveBeenCalledTimes(1)
      expect(result).toHaveLength(1)
      expect(result[0].url.startsWith(`${envConfig.PREFIX_STATIC_ENDPOINT}/`)).toBe(true)
      expect(result[0].url).toMatch(/\.png$/)
    })
  })

  describe('resolveStaticFilePath', () => {
    it('ném NotFoundRecordException khi filename chứa ".." (path traversal)', async () => {
      // Thử gọi với '../.env'
      await expect(service.resolveStaticFilePath('../.env')).rejects.toBe(NotFoundRecordException)
    })
  })
})
