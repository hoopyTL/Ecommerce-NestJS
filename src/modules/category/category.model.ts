import {
  CategoryIncludeTranslationSchema,
  CategoryIncludeTranslationType,
  CategorySchema,
  CategoryType,
} from 'src/shared/models/shared-category.model'
import { z } from 'zod'

export { CategoryIncludeTranslationSchema, CategoryIncludeTranslationType, CategorySchema, CategoryType }

export const GetAllCategoriesResSchema = z.object({
  data: z.array(CategoryIncludeTranslationSchema),
  totalItems: z.number(),
})

export const GetAllCategoriesQuerySchema = z.object({
  parentCategoryId: z.coerce.number().int().positive().optional(),
})

export const GetCategoryParamsSchema = z
  .object({
    categoryId: z.coerce.number().int().positive(),
  })
  .strict()

export const GetCategoryDetailResSchema = CategoryIncludeTranslationSchema

export const CreateCategoryBodySchema = z
  .object({
    name: z.string().min(1).max(500),
    logo: z.string().min(1).max(1000).nullable().optional(),
    parentCategoryId: z.number().int().positive().nullable().optional(),
  })
  .strict()

export const UpdateCategoryBodySchema = CreateCategoryBodySchema

export type GetAllCategoriesResType = z.infer<typeof GetAllCategoriesResSchema>
export type GetAllCategoriesQueryType = z.infer<typeof GetAllCategoriesQuerySchema>
export type GetCategoryParamsType = z.infer<typeof GetCategoryParamsSchema>
export type GetCategoryDetailResType = z.infer<typeof GetCategoryDetailResSchema>
export type CreateCategoryBodyType = z.infer<typeof CreateCategoryBodySchema>
export type UpdateCategoryBodyType = z.infer<typeof UpdateCategoryBodySchema>
