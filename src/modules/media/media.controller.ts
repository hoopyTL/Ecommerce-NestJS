import { Body, Controller, Get, Param, Post, Res, UploadedFiles, UseInterceptors } from '@nestjs/common'
import { FilesInterceptor } from '@nestjs/platform-express'
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger'
import { SkipThrottle, Throttle } from '@nestjs/throttler'
import type { Response } from 'express'
import { ZodSerializerDto } from 'nestjs-zod'
import { IsPublic } from 'src/common/decorators/is-public.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { SkipPermission } from 'src/common/decorators/skip-permission.decorator'
import { MAX_UPLOAD_FILES } from 'src/shared/constants/media.constant'
import { PresignedUploadFileBodyDTO, PresignedUploadFileResDTO } from './media.dto'
import { MediaService } from './media.service'

@ApiTags('Media')
@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('images/upload')
  @ApiBearerAuth()
  @SkipPermission()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Upload up to 5 images (max 5MB each)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          items: {
            type: 'string',
            format: 'binary',
          },
        },
      },
      required: ['files'],
    },
  })
  @UseInterceptors(FilesInterceptor('files', MAX_UPLOAD_FILES))
  @ResponseMessage('Images uploaded successfully')
  uploadFiles(@UploadedFiles() files: Array<Express.Multer.File>) {
    return this.mediaService.uploadFiles(files)
  }

  @Post('images/upload/presigned-url')
  @ApiBearerAuth()
  @SkipPermission()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Generate S3 presigned PUT URL for direct image upload' })
  @ZodSerializerDto(PresignedUploadFileResDTO)
  @ResponseMessage('Presigned URL generated successfully')
  createPresignedUrl(@Body() body: PresignedUploadFileBodyDTO) {
    return this.mediaService.getPresignedUrl(body)
  }

  @Get('static/:filename')
  @IsPublic()
  @SkipThrottle()
  @ApiOperation({ summary: 'Serve uploaded static image by filename' })
  async serveFile(@Param('filename') filename: string, @Res() res: Response) {
    const filePath = await this.mediaService.resolveStaticFilePath(filename)
    return res.sendFile(filePath)
  }
}
