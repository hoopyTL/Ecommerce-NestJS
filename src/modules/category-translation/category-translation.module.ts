import { Module } from '@nestjs/common'
import { CategoryTranslationController } from './category-translation.controller'
import { CategoryTranslationRepo } from './category-translation.repo'
import { CategoryTranslationService } from './category-translation.service'

@Module({
  controllers: [CategoryTranslationController],
  providers: [CategoryTranslationService, CategoryTranslationRepo],
})
export class CategoryTranslationModule {}
