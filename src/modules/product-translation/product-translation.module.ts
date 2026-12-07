import { Module } from '@nestjs/common'
import { ProductTranslationController } from './product-translation.controller'
import { ProductTranslationRepo } from './product-translation.repo'
import { ProductTranslationService } from './product-translation.service'

@Module({
  controllers: [ProductTranslationController],
  providers: [ProductTranslationService, ProductTranslationRepo],
})
export class ProductTranslationModule {}
