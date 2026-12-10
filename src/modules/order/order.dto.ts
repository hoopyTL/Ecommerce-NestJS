import { createZodDto } from 'nestjs-zod'
import {
  CancelOrderResSchema,
  CreateOrderBodySchema,
  CreateOrderResSchema,
  GetManageOrderListQuerySchema,
  GetOrderDetailResSchema,
  GetOrderListQuerySchema,
  GetOrderListResSchema,
  GetOrderParamsSchema,
  UpdateOrderStatusBodySchema,
  UpdateOrderStatusResSchema,
} from './order.model'

export class GetOrderListQueryDTO extends createZodDto(GetOrderListQuerySchema) {}
export class GetManageOrderListQueryDTO extends createZodDto(GetManageOrderListQuerySchema) {}
export class GetOrderParamsDTO extends createZodDto(GetOrderParamsSchema) {}
export class GetOrderListResDTO extends createZodDto(GetOrderListResSchema) {}
export class GetOrderDetailResDTO extends createZodDto(GetOrderDetailResSchema) {}
export class CreateOrderBodyDTO extends createZodDto(CreateOrderBodySchema) {}
export class CreateOrderResDTO extends createZodDto(CreateOrderResSchema) {}
export class CancelOrderResDTO extends createZodDto(CancelOrderResSchema) {}
export class UpdateOrderStatusBodyDTO extends createZodDto(UpdateOrderStatusBodySchema) {}
export class UpdateOrderStatusResDTO extends createZodDto(UpdateOrderStatusResSchema) {}
