import { Module } from '@nestjs/common'
import { BrandController } from './brand.controller'
import { BrandRepo } from './brand.repo'
import { BrandService } from './brand.service'

@Module({
  controllers: [BrandController],
  providers: [BrandService, BrandRepo],
})
export class BrandModule {}
