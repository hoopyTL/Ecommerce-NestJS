import { Controller, Get, Param, Post, Res, UploadedFiles, UseInterceptors } from '@nestjs/common'
import { FilesInterceptor } from '@nestjs/platform-express'
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger'
import type { Response } from 'express'
import { IsPublic } from 'src/common/decorators/is-public.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { SkipPermission } from 'src/common/decorators/skip-permission.decorator'
import { MAX_UPLOAD_FILES } from 'src/shared/constants/media.constant'
import { MediaService } from './media.service'

@ApiTags('Media')
@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('images/upload')
  @ApiBearerAuth()
  @SkipPermission()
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

  @Get('static/:filename')
  @IsPublic()
  @ApiOperation({ summary: 'Serve uploaded static image by filename' })
  async serveFile(@Param('filename') filename: string, @Res() res: Response) {
    const filePath = await this.mediaService.resolveStaticFilePath(filename)
    return res.sendFile(filePath)
  }
}
