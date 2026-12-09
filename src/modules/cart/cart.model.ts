import { ProductSchema, ProductShopSchema } from 'src/shared/models/shared-product.model'
import { ProductTranslationSchema } from 'src/shared/models/shared-product-translation.model'
import { SKUSchema } from 'src/shared/models/shared-sku.model'
import { z } from 'zod'

export const MAX_INT4 = 2_147_483_647
export const MAX_CART_PAGE = 21_474_836

export const CartItemSchema = z.object({
  id: z.number(),
  quantity: z.number().int().positive(),
  skuId: z.number(),
  userId: z.number(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export const CartProductSchema = ProductSchema.extend({
  productTranslations: z.array(ProductTranslationSchema),
})

export const CartSKUSchema = SKUSchema.extend({
  product: CartProductSchema,
})

export const CartItemDetailSchema = CartItemSchema.extend({
  sku: CartSKUSchema,
})

export const CartGroupByShopSchema = z.object({
  shop: ProductShopSchema,
  cartItems: z.array(CartItemDetailSchema),
})

export const GetCartResSchema = z.object({
  data: z.array(CartGroupByShopSchema),
  totalItems: z.number(),
  page: z.number(),
  limit: z.number(),
  totalPages: z.number(),
})

export const GetCartQuerySchema = z.object({
  page: z.coerce.number().int().positive().max(MAX_CART_PAGE).default(1),
  limit: z.coerce.number().int().positive().max(100).default(10),
})

export const GetCartItemParamsSchema = z
  .object({
    cartItemId: z.coerce.number().int().positive().max(MAX_INT4),
  })
  .strict()

export const AddToCartBodySchema = z
  .object({
    skuId: z.number().int().positive().max(MAX_INT4),
    quantity: z.number().int().positive().max(MAX_INT4),
  })
  .strict()

export const UpdateCartItemBodySchema = AddToCartBodySchema

export const DeleteCartBodySchema = z
  .object({
    cartItemIds: z.array(z.number().int().positive().max(MAX_INT4)).min(1).max(100),
  })
  .strict()

export const DeleteCartResSchema = z.object({
  deletedCount: z.number().int().min(0),
})

export type CartItemType = z.infer<typeof CartItemSchema>
export type CartProductType = z.infer<typeof CartProductSchema>
export type CartSKUType = z.infer<typeof CartSKUSchema>
export type CartItemDetailType = z.infer<typeof CartItemDetailSchema>
export type CartGroupByShopType = z.infer<typeof CartGroupByShopSchema>
export type GetCartResType = z.infer<typeof GetCartResSchema>
export type GetCartQueryType = z.infer<typeof GetCartQuerySchema>
export type GetCartItemParamsType = z.infer<typeof GetCartItemParamsSchema>
export type AddToCartBodyType = z.infer<typeof AddToCartBodySchema>
export type UpdateCartItemBodyType = z.infer<typeof UpdateCartItemBodySchema>
export type DeleteCartBodyType = z.infer<typeof DeleteCartBodySchema>
export type DeleteCartResType = z.infer<typeof DeleteCartResSchema>
