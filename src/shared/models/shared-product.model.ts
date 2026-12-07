import { z } from 'zod'

export const VariantSchema = z
  .object({
    value: z.string().trim().min(1).max(255),
    options: z.array(z.string().trim().min(1).max(255)).min(1),
  })
  .strict()

export const VariantsSchema = z.array(VariantSchema)

export const ProductShopSchema = z.object({
  id: z.number(),
  name: z.string(),
  avatar: z.string().nullable(),
})

export const ProductSchema = z.object({
  id: z.number(),
  publishedAt: z.date().nullable(), // Không dùng coerce vì ....
  name: z.string().min(1).max(500),
  basePrice: z.number().positive(),
  virtualPrice: z.number().positive(),
  brandId: z.number(),
  images: z.array(z.string()),
  variants: VariantsSchema, // Json field represented as a record
  createdById: z.number(),
  updatedById: z.number().nullable(),
  deletedById: z.number().nullable(),
  deletedAt: z.date().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export type VariantType = z.infer<typeof VariantSchema>
export type VariantsType = z.infer<typeof VariantsSchema>
export type ProductShopType = z.infer<typeof ProductShopSchema>
export type ProductType = z.infer<typeof ProductSchema>
