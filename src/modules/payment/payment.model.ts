import { OrderStatus } from 'src/shared/constants/order.constant'
import { PaymentStatus, WebhookPaymentStatus } from 'src/shared/constants/payment.constant'
import { z } from 'zod'
import { MAX_INT4, parseSepayTransactionDate } from './payment.helper'

export { MAX_INT4 }

export const PaymentOrderStatusSchema = z.enum([
  OrderStatus.PENDING_PAYMENT,
  OrderStatus.PENDING_PICKUP,
  OrderStatus.PENDING_DELIVERY,
  OrderStatus.DELIVERED,
  OrderStatus.RETURNED,
  OrderStatus.CANCELLED,
])

export const PaymentSessionStatusSchema = z.enum([PaymentStatus.PENDING, PaymentStatus.SUCCESS, PaymentStatus.FAILED])

export const WebhookPaymentStatusSchema = z.enum([
  WebhookPaymentStatus.PROCESSED,
  WebhookPaymentStatus.ALREADY_PROCESSED,
  WebhookPaymentStatus.IGNORED_OUTGOING,
  WebhookPaymentStatus.INVALID_PAYMENT_CODE,
  WebhookPaymentStatus.PAYMENT_NOT_FOUND,
  WebhookPaymentStatus.PAYMENT_ALREADY_PROCESSED,
  WebhookPaymentStatus.PRICE_NOT_MATCH,
  WebhookPaymentStatus.PAYMENT_EXPIRED,
])

export const GetPaymentParamsSchema = z
  .object({
    paymentId: z.coerce.number().int().positive().max(MAX_INT4),
  })
  .strict()

export const PaymentOrderSummarySchema = z.object({
  id: z.number(),
  shopId: z.number().nullable(),
  status: PaymentOrderStatusSchema,
  totalAmount: z.number(),
  createdAt: z.date(),
})

export const GetPaymentDetailResSchema = z.object({
  id: z.number(),
  status: PaymentSessionStatusSchema,
  paymentCode: z.string(),
  totalAmount: z.number(),
  expiresAt: z.date(),
  createdAt: z.date(),
  updatedAt: z.date(),
  orders: z.array(PaymentOrderSummarySchema),
})

export const WebhookPaymentBodySchema = z.object({
  id: z.number().int().positive(),
  gateway: z.string().trim().min(1).max(100),
  transactionDate: z
    .string()
    .trim()
    .refine((value) => parseSepayTransactionDate(value) !== null, {
      message: 'Invalid transactionDate format',
    }),
  accountNumber: z.string().max(100).nullable().optional(),
  code: z.string().max(250).nullable().optional(),
  content: z.string().nullable().optional(),
  transferType: z.enum(['in', 'out']),
  transferAmount: z.number().int().positive().max(MAX_INT4),
  accumulated: z.number().int().min(0).max(MAX_INT4).nullable().optional(),
  subAccount: z.string().max(250).nullable().optional(),
  referenceCode: z.string().max(255).nullable().optional(),
  description: z.string().nullable().optional(),
})

export const WebhookPaymentResSchema = z.object({
  success: z.literal(true),
  status: WebhookPaymentStatusSchema,
  message: z.string(),
})

export type GetPaymentParamsType = z.infer<typeof GetPaymentParamsSchema>
export type PaymentOrderSummaryType = z.infer<typeof PaymentOrderSummarySchema>
export type GetPaymentDetailResType = z.infer<typeof GetPaymentDetailResSchema>
export type WebhookPaymentBodyType = z.infer<typeof WebhookPaymentBodySchema>
export type WebhookPaymentResType = z.infer<typeof WebhookPaymentResSchema>
