import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common'
import * as fs from 'fs'
import * as mime from 'mime-types'
import * as path from 'path'
import { envConfig } from 'src/shared/config/env.config'
import {
  ALLOWED_IMAGE_EXTENSIONS,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_FILE_SIZE,
  UPLOAD_DIR,
} from 'src/shared/constants/media.constant'
import { NotFoundRecordException } from 'src/shared/error'
import { generateRandomFilename } from 'src/shared/helpers'
import { S3Service } from 'src/shared/services/s3.service'
import { PresignedUploadFileBodyType, PresignedUploadFileResType } from './media.model'

const SAFE_FILENAME_REGEX = /^[a-zA-Z0-9._-]+$/

@Injectable()
export class MediaService {
  constructor(private readonly s3Service: S3Service) {}

  async uploadFiles(files: Array<Express.Multer.File>) {
    if (!files || files.length === 0) {
      throw new BadRequestException('Error.FilesRequired')
    }

    // Validate toàn bộ batch trước — 1 file lỗi là dừng, không ghi bất kỳ file nào ra đĩa hay S3
    for (const file of files) {
      const ext = path.extname(file.originalname).toLowerCase()
      const isValidType = ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype) && ALLOWED_IMAGE_EXTENSIONS.has(ext)
      if (!isValidType) {
        throw new UnprocessableEntityException('Error.InvalidFileType')
      }
      if (file.size > MAX_FILE_SIZE) {
        throw new UnprocessableEntityException('Error.FileTooLarge')
      }
    }

    if (this.s3Service.isConfigured()) {
      return Promise.all(
        files.map(async (file) => {
          const filename = generateRandomFilename(file.originalname)
          const url = await this.s3Service.uploadFile({
            key: `images/${filename}`,
            body: file.buffer,
            contentType: file.mimetype,
          })
          return { url }
        }),
      )
    }

    // Fallback lưu local disk khi chưa cấu hình S3_*
    return Promise.all(
      files.map(async (file) => {
        const filename = generateRandomFilename(file.originalname)
        await fs.promises.writeFile(path.join(UPLOAD_DIR, filename), file.buffer)
        return {
          url: `${envConfig.PREFIX_STATIC_ENDPOINT}/${filename}`,
        }
      }),
    )
  }

  async getPresignedUrl({ filename, filesize }: PresignedUploadFileBodyType): Promise<PresignedUploadFileResType> {
    if (!this.s3Service.isConfigured()) {
      throw new ServiceUnavailableException('Error.S3NotConfigured')
    }

    const contentType = mime.lookup(filename)
    if (!contentType || !ALLOWED_IMAGE_MIME_TYPES.has(contentType)) {
      throw new UnprocessableEntityException('Error.InvalidFileType')
    }

    const key = `images/${generateRandomFilename(filename)}`
    const presignedUrl = await this.s3Service.createPresignedPutUrl({
      key,
      contentType,
      contentLength: filesize,
      expiresIn: 60,
    })

    return {
      presignedUrl,
      url: presignedUrl.split('?')[0],
    }
  }

  // Lấy đường dẫn file từ tên file để serve static file
  async resolveStaticFilePath(filename: string): Promise<string> {
    if (!SAFE_FILENAME_REGEX.test(filename) || filename.includes('..')) {
      throw NotFoundRecordException
    }

    const resolvedPath = path.resolve(UPLOAD_DIR, filename)
    if (!resolvedPath.startsWith(`${UPLOAD_DIR}${path.sep}`)) {
      throw NotFoundRecordException
    }

    try {
      await fs.promises.access(resolvedPath, fs.constants.R_OK)
      return resolvedPath
    } catch {
      throw NotFoundRecordException
    }
  }
}
