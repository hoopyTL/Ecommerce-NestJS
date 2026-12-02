import { Module, OnModuleInit } from '@nestjs/common'
import { MulterModule } from '@nestjs/platform-express'
import * as fs from 'fs'
import { memoryStorage } from 'multer'
import { MAX_FILE_SIZE, MAX_UPLOAD_FILES, UPLOAD_DIR } from 'src/shared/constants/media.constant'
import { MediaController } from './media.controller'
import { MediaService } from './media.service'

@Module({
  imports: [
    MulterModule.register({
      storage: memoryStorage(),
      limits: {
        fileSize: MAX_FILE_SIZE,
        files: MAX_UPLOAD_FILES,
      },
    }),
  ],
  controllers: [MediaController],
  providers: [MediaService],
})
export class MediaModule implements OnModuleInit {
  onModuleInit() {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true })
  }
}
