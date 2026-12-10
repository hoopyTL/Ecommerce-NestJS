import { OrderStatus } from 'src/shared/constants/order.constant'
import { PaymentStatus } from 'src/shared/constants/payment.constant'
import { z } from 'zod'

export const MAX_INT4 = 2_147_483_647
export const MAX_ORDER_PAGE = 21_474_836
export const MAX_CHECKOUT_SHOPS = 20
export const MAX_CHECKOUT_CART_ITEMS = 100

export const OrderValidationError = {
  DuplicateShopInOrder: 'Error.DuplicateShopInOrder',
  DuplicateCartItemIdInOrder: 'Error.DuplicateCartItemIdInOrder',
  TooManyCartItemsInOrder: 'Error.TooManyCartItemsInOrder',
} as const

export const OrderStatusSchema = z.enum([
  OrderStatus.PENDING_PAYMENT,
  OrderStatus.PENDING_PICKUP,
  OrderStatus.PENDING_DELIVERY,
  OrderStatus.DELIVERED,
  OrderStatus.RETURNED,
  OrderStatus.CANCELLED,
])

export const PaymentStatusSchema = z.enum([PaymentStatus.PENDING, PaymentStatus.SUCCESS, PaymentStatus.FAILED])

export const OrderReceiverInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    phone: z.string().trim().min(9).max(15),
    address: z.string().trim().min(1).max(500),
  })
  .strict()

export const OrderReceiverSchema = z.object({
  name: z.string(),
  phone: z.string(),
  address: z.string(),
})

export const ProductSKUSnapshotTranslationSchema = z.object({
  id: z.number(),
  name: z.string(),
  description: z.string(),
  languageId: z.string(),
})

export const ProductSKUSnapshotSchema = z.object({
  id: z.number(),
  productName: z.string(),
  skuPrice: z.number(),
  image: z.string(),
  skuValue: z.string(),
  skuId: z.number().nullable(),
  orderId: z.number().nullable(),
  quantity: z.number().int().positive(),
  productId: z.number().nullable(),
  productTranslations: z.array(ProductSKUSnapshotTranslationSchema),
  createdAt: z.date(),
})

export const OrderSchema = z.object({
  id: z.number(),
  userId: z.number(),
  status: OrderStatusSchema,
  receiver: OrderReceiverSchema,
  shopId: z.number().nullable(),
  paymentId: z.number(),
  createdById: z.number().nullable(),
  updatedById: z.number().nullable(),
  deletedById: z.number().nullable(),
  deletedAt: z.date().nullable(),
  createdAt: z.date(),
  updatedAt: z.date(),
})

export const OrderWithItemsSchema = OrderSchema.extend({
  items: z.array(ProductSKUSnapshotSchema),
})

export const OrderPaymentSummarySchema = z.object({
  id: z.number(),
  status: PaymentStatusSchema,
  createdAt: z.date(),
})

export const GetOrderDetailResSchema = OrderWithItemsSchema.extend({
  payment: OrderPaymentSummarySchema,
})

export const GetOrderListResSchema = z.object({
  data: z.array(OrderWithItemsSchema),
  totalItems: z.number(),
  page: z.number(),
  limit: z.number(),
  totalPages: z.number(),
})

export const GetOrderListQuerySchema = z.object({
  page: z.coerce.number().int().positive().max(MAX_ORDER_PAGE).default(1),
  limit: z.coerce.number().int().positive().max(100).default(10),
  status: OrderStatusSchema.optional(),
})

export const GetManageOrderListQuerySchema = GetOrderListQuerySchema.extend({
  shopId: z.coerce.number().int().positive().max(MAX_INT4).optional(),
  userId: z.coerce.number().int().positive().max(MAX_INT4).optional(),
})

export const GetOrderParamsSchema = z
  .object({
    orderId: z.coerce.number().int().positive().max(MAX_INT4),
  })
  .strict()

export const CreateOrderItemBodySchema = z
  .object({
    shopId: z.number().int().positive().max(MAX_INT4),
    receiver: OrderReceiverInputSchema,
    cartItemIds: z.array(z.number().int().positive().max(MAX_INT4)).min(1).max(MAX_CHECKOUT_CART_ITEMS),
  })
  .strict()

export const CreateOrderBodySchema = z
  .array(CreateOrderItemBodySchema)
  .min(1)
  .max(MAX_CHECKOUT_SHOPS)
  .superRefine((groups, ctx) => {
    const seenShopIds = new Set<number>()
    const seenCartItemIds = new Set<number>()
    let totalCartItems = 0

    for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
      const group = groups[groupIndex]

      if (seenShopIds.has(group.shopId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [groupIndex, 'shopId'],
          message: OrderValidationError.DuplicateShopInOrder,
        })
      } else {
        seenShopIds.add(group.shopId)
      }

      totalCartItems += group.cartItemIds.length

      for (let itemIndex = 0; itemIndex < group.cartItemIds.length; itemIndex++) {
        const cartItemId = group.cartItemIds[itemIndex]
        if (seenCartItemIds.has(cartItemId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [groupIndex, 'cartItemIds', itemIndex],
            message: OrderValidationError.DuplicateCartItemIdInOrder,
          })
        } else {
          seenCartItemIds.add(cartItemId)
        }
      }
    }

    if (totalCartItems > MAX_CHECKOUT_CART_ITEMS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [],
        message: OrderValidationError.TooManyCartItemsInOrder,
      })
    }
  })

export const CreateOrderResSchema = z.object({
  paymentId: z.number(),
  orders: z.array(OrderWithItemsSchema),
})

export const CancelOrderResSchema = CreateOrderResSchema

export const UpdateOrderStatusBodySchema = z
  .object({
    status: OrderStatusSchema,
  })
  .strict()

export const UpdateOrderStatusResSchema = OrderWithItemsSchema

export type OrderReceiverInputType = z.infer<typeof OrderReceiverInputSchema>
export type OrderReceiverType = z.infer<typeof OrderReceiverSchema>
export type ProductSKUSnapshotTranslationType = z.infer<typeof ProductSKUSnapshotTranslationSchema>
export type ProductSKUSnapshotType = z.infer<typeof ProductSKUSnapshotSchema>
export type OrderType = z.infer<typeof OrderSchema>
export type OrderWithItemsType = z.infer<typeof OrderWithItemsSchema>
export type OrderPaymentSummaryType = z.infer<typeof OrderPaymentSummarySchema>
export type GetOrderDetailResType = z.infer<typeof GetOrderDetailResSchema>
export type GetOrderListResType = z.infer<typeof GetOrderListResSchema>
export type GetOrderListQueryType = z.infer<typeof GetOrderListQuerySchema>
export type GetManageOrderListQueryType = z.infer<typeof GetManageOrderListQuerySchema>
export type GetOrderParamsType = z.infer<typeof GetOrderParamsSchema>
export type CreateOrderItemBodyType = z.infer<typeof CreateOrderItemBodySchema>
export type CreateOrderBodyType = z.infer<typeof CreateOrderBodySchema>
export type CreateOrderResType = z.infer<typeof CreateOrderResSchema>
export type CancelOrderResType = z.infer<typeof CancelOrderResSchema>
export type UpdateOrderStatusBodyType = z.infer<typeof UpdateOrderStatusBodySchema>
export type UpdateOrderStatusResType = z.infer<typeof UpdateOrderStatusResSchema>
