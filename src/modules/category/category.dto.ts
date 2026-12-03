import { createZodDto } from 'nestjs-zod'
import {
  CategorySchema,
  CreateCategoryBodySchema,
  GetAllCategoriesQuerySchema,
  GetAllCategoriesResSchema,
  GetCategoryDetailResSchema,
  GetCategoryParamsSchema,
  UpdateCategoryBodySchema,
} from './category.model'

export class CategoryResDTO extends createZodDto(CategorySchema) {}
export class GetAllCategoriesQueryDTO extends createZodDto(GetAllCategoriesQuerySchema) {}
export class GetAllCategoriesResDTO extends createZodDto(GetAllCategoriesResSchema) {}
export class GetCategoryParamsDTO extends createZodDto(GetCategoryParamsSchema) {}
export class GetCategoryDetailResDTO extends createZodDto(GetCategoryDetailResSchema) {}
export class CreateCategoryBodyDTO extends createZodDto(CreateCategoryBodySchema) {}
export class UpdateCategoryBodyDTO extends createZodDto(UpdateCategoryBodySchema) {}
