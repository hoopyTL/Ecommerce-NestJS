import { CategoryTranslationSchema, CategoryTranslationType } from 'src/shared/models/shared-category-translation.model'
import { z } from 'zod'

export { CategoryTranslationSchema, CategoryTranslationType }

export const GetCategoryTranslationParamsSchema = z
  .object({
    categoryTranslationId: z.coerce.number().int().positive(),
  })
  .strict()

export const GetCategoryTranslationDetailResSchema = CategoryTranslationSchema

export const CreateCategoryTranslationBodySchema = CategoryTranslationSchema.pick({
  categoryId: true,
  languageId: true,
  name: true,
  description: true,
})
  .extend({
    categoryId: z.number().int().positive(),
    languageId: z.string().min(1).max(10),
  })
  .strict()

export const UpdateCategoryTranslationBodySchema = CreateCategoryTranslationBodySchema

export type GetCategoryTranslationParamsType = z.infer<typeof GetCategoryTranslationParamsSchema>
export type GetCategoryTranslationDetailResType = z.infer<typeof GetCategoryTranslationDetailResSchema>
export type CreateCategoryTranslationBodyType = z.infer<typeof CreateCategoryTranslationBodySchema>
export type UpdateCategoryTranslationBodyType = z.infer<typeof UpdateCategoryTranslationBodySchema>
