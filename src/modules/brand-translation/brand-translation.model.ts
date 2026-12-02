import { BrandTranslationSchema, BrandTranslationType } from 'src/shared/models/shared-brand-translation.model'
import { z } from 'zod'

export { BrandTranslationSchema, BrandTranslationType }

export const GetBrandTranslationParamsSchema = z
  .object({
    brandTranslationId: z.coerce.number().int().positive(),
  })
  .strict()

export const GetBrandTranslationDetailResSchema = BrandTranslationSchema

export const CreateBrandTranslationBodySchema = BrandTranslationSchema.pick({
  brandId: true,
  languageId: true,
  name: true,
  description: true,
})
  .extend({
    brandId: z.number().int().positive(),
    languageId: z.string().min(1).max(10),
  })
  .strict()

export const UpdateBrandTranslationBodySchema = CreateBrandTranslationBodySchema

export type GetBrandTranslationParamsType = z.infer<typeof GetBrandTranslationParamsSchema>
export type GetBrandTranslationDetailResType = z.infer<typeof GetBrandTranslationDetailResSchema>
export type CreateBrandTranslationBodyType = z.infer<typeof CreateBrandTranslationBodySchema>
export type UpdateBrandTranslationBodyType = z.infer<typeof UpdateBrandTranslationBodySchema>
