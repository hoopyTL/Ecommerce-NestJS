import { createZodDto } from 'nestjs-zod'
import {
  AddToCartBodySchema,
  CartItemSchema,
  DeleteCartBodySchema,
  DeleteCartResSchema,
  GetCartItemParamsSchema,
  GetCartQuerySchema,
  GetCartResSchema,
  UpdateCartItemBodySchema,
} from './cart.model'

export class GetCartQueryDTO extends createZodDto(GetCartQuerySchema) {}
export class CartItemResDTO extends createZodDto(CartItemSchema) {}
export class GetCartResDTO extends createZodDto(GetCartResSchema) {}
export class GetCartItemParamsDTO extends createZodDto(GetCartItemParamsSchema) {}
export class AddToCartBodyDTO extends createZodDto(AddToCartBodySchema) {}
export class UpdateCartItemBodyDTO extends createZodDto(UpdateCartItemBodySchema) {}
export class DeleteCartBodyDTO extends createZodDto(DeleteCartBodySchema) {}
export class DeleteCartResDTO extends createZodDto(DeleteCartResSchema) {}
