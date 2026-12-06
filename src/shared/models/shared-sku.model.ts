import { z } from 'zod'

export const SKUSchema = z.object({
  id: z.number(),
  value: z.string().max(500),
  price: z.number().positive(),
  stock: z.number().int().min(0),
  image: z.string().max(1000),
  productId: z.number(),
  createdById: z.number(),
  updatedById: z.number().nullable(),
  deletedById: z.number().nullable(),
  deletedAt: z.date().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export type SKUType = z.infer<typeof SKUSchema>
