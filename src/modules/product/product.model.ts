import { OrderBy, SortBy } from 'src/shared/constants/other.constant'
import { PaginationQuerySchema } from 'src/shared/models/request.model'
import { BrandIncludeTranslationSchema } from 'src/shared/models/shared-brand.model'
import { CategoryIncludeTranslationSchema } from 'src/shared/models/shared-category.model'
import {
  ProductSchema,
  ProductShopSchema,
  ProductType,
  VariantSchema,
  VariantsSchema,
  VariantsType,
} from 'src/shared/models/shared-product.model'
import { ProductTranslationSchema } from 'src/shared/models/shared-product-translation.model'
import { SKUSchema, SKUType } from 'src/shared/models/shared-sku.model'
import { z } from 'zod'
import { ProductValidationError } from './product.error'
import { validateVariantsAndSKUs } from './product.helper'

export {
  ProductSchema,
  ProductShopSchema,
  ProductType,
  SKUSchema,
  SKUType,
  VariantSchema,
  VariantsSchema,
  VariantsType,
}

// Query String
const rejectEmptyString = (val: unknown): unknown => (typeof val === 'string' && val.trim() === '' ? Number.NaN : val)

const QueryNonNegativeNumberSchema = z.preprocess(rejectEmptyString, z.coerce.number().min(0))

const QueryPositiveIntSchema = z.preprocess(rejectEmptyString, z.coerce.number().int().positive())

const QueryPositiveIntArraySchema = z.preprocess((val) => {
  if (val === undefined) {
    return undefined
  }
  const list = Array.isArray(val) ? val : [val]
  return list.map(rejectEmptyString)
}, z.array(z.coerce.number().int().positive()).min(1))

const QueryBooleanSchema = z.preprocess((val) => {
  if (val === 'true' || val === true) {
    return true
  }
  if (val === 'false' || val === false) {
    return false
  }
  return val
}, z.boolean())

const PublishedAtBodySchema = z
  .string()
  .datetime({ offset: true })
  .transform((val) => new Date(val))
  .nullable()
  .optional()

const validatePriceRange = (data: { minPrice?: number; maxPrice?: number }, ctx: z.RefinementCtx): void => {
  if (data.minPrice !== undefined && data.maxPrice !== undefined && data.minPrice > data.maxPrice) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['maxPrice'],
      message: ProductValidationError.InvalidPriceRange,
    })
  }
}

export const ProductListItemSchema = ProductSchema.extend({
  productTranslations: z.array(ProductTranslationSchema),
})

export const GetProductsResSchema = z.object({
  data: z.array(ProductListItemSchema),
  totalItems: z.number(),
  page: z.number(),
  limit: z.number(),
  totalPages: z.number(),
})

export const GetProductDetailResSchema = ProductSchema.extend({
  productTranslations: z.array(ProductTranslationSchema),
  skus: z.array(SKUSchema),
  brand: BrandIncludeTranslationSchema,
  categories: z.array(CategoryIncludeTranslationSchema),
  createdBy: ProductShopSchema,
})

// Query schemas intentionally omit .strict() to stay compatible with nestjs-i18n ?lang=
const BaseGetProductsQueryObjectSchema = PaginationQuerySchema.extend({
  name: z.string().trim().min(1).optional(),
  brandIds: QueryPositiveIntArraySchema.optional(),
  categories: QueryPositiveIntArraySchema.optional(),
  minPrice: QueryNonNegativeNumberSchema.optional(),
  maxPrice: QueryNonNegativeNumberSchema.optional(),
  createdById: QueryPositiveIntSchema.optional(),
  orderBy: z.enum([OrderBy.Price, OrderBy.CreatedAt, OrderBy.Sale]).default(OrderBy.CreatedAt),
  sortBy: z.enum([SortBy.Asc, SortBy.Desc]).default(SortBy.Desc),
})

export const GetProductsQuerySchema = BaseGetProductsQueryObjectSchema.superRefine(validatePriceRange)

export const GetManageProductsQuerySchema = BaseGetProductsQueryObjectSchema.extend({
  isPublic: QueryBooleanSchema.optional(),
}).superRefine(validatePriceRange)

export const GetProductParamsSchema = z
  .object({
    productId: z.coerce.number().int().positive(),
  })
  .strict()

export const UpsertSKUBodySchema = z
  .object({
    value: z.string().trim().max(500),
    price: z.number().positive(),
    stock: z.number().int().min(0),
    image: z.string().max(1000),
  })
  .strict()

export const CreateProductBodySchema = z
  .object({
    name: z.string().trim().min(1).max(500),
    publishedAt: PublishedAtBodySchema,
    basePrice: z.number().positive(),
    virtualPrice: z.number().positive(),
    brandId: z.number().int().positive(),
    images: z.array(z.string().min(1).max(1000)).max(20),
    categories: z.array(z.number().int().positive()).min(1),
    variants: z.array(VariantSchema).max(10),
    skus: z.array(UpsertSKUBodySchema).min(1).max(500),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.virtualPrice < data.basePrice) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['virtualPrice'],
        message: ProductValidationError.InvalidVirtualPrice,
      })
    }

    if (new Set(data.categories).size !== data.categories.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['categories'],
        message: ProductValidationError.DuplicateCategoryIds,
      })
    }

    validateVariantsAndSKUs(data.variants, data.skus, ctx)
  })

export const UpdateProductBodySchema = CreateProductBodySchema

export type ProductListItemType = z.infer<typeof ProductListItemSchema>
export type GetProductsResType = z.infer<typeof GetProductsResSchema>
export type GetProductDetailResType = z.infer<typeof GetProductDetailResSchema>
export type GetProductsQueryType = z.infer<typeof GetProductsQuerySchema>
export type GetManageProductsQueryType = z.infer<typeof GetManageProductsQuerySchema>
export type GetProductParamsType = z.infer<typeof GetProductParamsSchema>
export type UpsertSKUBodyType = z.infer<typeof UpsertSKUBodySchema>
export type CreateProductBodyType = z.infer<typeof CreateProductBodySchema>
export type UpdateProductBodyType = z.infer<typeof UpdateProductBodySchema>
