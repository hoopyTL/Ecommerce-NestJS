import { createZodDto } from 'nestjs-zod'
import {
  CreateProductTranslationBodySchema,
  GetProductTranslationDetailResSchema,
  GetProductTranslationParamsSchema,
  UpdateProductTranslationBodySchema,
} from './product-translation.model'

export class GetProductTranslationParamsDTO extends createZodDto(GetProductTranslationParamsSchema) {}
export class GetProductTranslationDetailResDTO extends createZodDto(GetProductTranslationDetailResSchema) {}
export class CreateProductTranslationBodyDTO extends createZodDto(CreateProductTranslationBodySchema) {}
export class UpdateProductTranslationBodyDTO extends createZodDto(UpdateProductTranslationBodySchema) {}
