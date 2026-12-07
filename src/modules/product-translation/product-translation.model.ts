import { ProductTranslationSchema, ProductTranslationType } from 'src/shared/models/shared-product-translation.model'
import { z } from 'zod'

export { ProductTranslationSchema, ProductTranslationType }

export const ProductTranslationWithOwnerSchema = ProductTranslationSchema.extend({
  product: z.object({
    createdById: z.number(),
  }),
})

export const GetProductTranslationParamsSchema = z
  .object({
    productTranslationId: z.coerce.number().int().positive(),
  })
  .strict()

export const GetProductTranslationDetailResSchema = ProductTranslationSchema

export const CreateProductTranslationBodySchema = ProductTranslationSchema.pick({
  productId: true,
  languageId: true,
  name: true,
  description: true,
})
  .extend({
    productId: z.number().int().positive(),
    languageId: z.string().trim().min(1).max(10),
    name: z.string().trim().min(1).max(500),
  })
  .strict()

export const UpdateProductTranslationBodySchema = CreateProductTranslationBodySchema

export type ProductTranslationWithOwnerType = z.infer<typeof ProductTranslationWithOwnerSchema>
export type GetProductTranslationParamsType = z.infer<typeof GetProductTranslationParamsSchema>
export type GetProductTranslationDetailResType = z.infer<typeof GetProductTranslationDetailResSchema>
export type CreateProductTranslationBodyType = z.infer<typeof CreateProductTranslationBodySchema>
export type UpdateProductTranslationBodyType = z.infer<typeof UpdateProductTranslationBodySchema>
