import { createZodDto } from 'nestjs-zod'
import {
  CreateProductBodySchema,
  GetManageProductsQuerySchema,
  GetProductDetailResSchema,
  GetProductParamsSchema,
  GetProductsQuerySchema,
  GetProductsResSchema,
  UpdateProductBodySchema,
} from './product.model'

export class GetProductsResDTO extends createZodDto(GetProductsResSchema) {}
export class GetProductDetailResDTO extends createZodDto(GetProductDetailResSchema) {}
export class GetProductsQueryDTO extends createZodDto(GetProductsQuerySchema) {}
export class GetManageProductsQueryDTO extends createZodDto(GetManageProductsQuerySchema) {}
export class GetProductParamsDTO extends createZodDto(GetProductParamsSchema) {}
export class CreateProductBodyDTO extends createZodDto(CreateProductBodySchema) {}
export class UpdateProductBodyDTO extends createZodDto(UpdateProductBodySchema) {}
