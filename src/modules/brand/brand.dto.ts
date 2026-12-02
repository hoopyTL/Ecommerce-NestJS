import { createZodDto } from 'nestjs-zod'
import {
  BrandSchema,
  CreateBrandBodySchema,
  GetBrandDetailResSchema,
  GetBrandParamsSchema,
  GetBrandsResSchema,
  UpdateBrandBodySchema,
} from './brand.model'

export class BrandResDTO extends createZodDto(BrandSchema) {}
export class GetBrandsResDTO extends createZodDto(GetBrandsResSchema) {}
export class GetBrandParamsDTO extends createZodDto(GetBrandParamsSchema) {}
export class GetBrandDetailResDTO extends createZodDto(GetBrandDetailResSchema) {}
export class CreateBrandBodyDTO extends createZodDto(CreateBrandBodySchema) {}
export class UpdateBrandBodyDTO extends createZodDto(UpdateBrandBodySchema) {}
