export const PaymentStatus = {
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
} as const

export type PaymentStatusType = (typeof PaymentStatus)[keyof typeof PaymentStatus]

export const PAYMENT_QUEUE_NAME = 'payment'
export const CANCEL_PAYMENT_JOB_NAME = 'cancel-payment'

export const WebhookPaymentStatus = {
  PROCESSED: 'PROCESSED',
  ALREADY_PROCESSED: 'ALREADY_PROCESSED',
  IGNORED_OUTGOING: 'IGNORED_OUTGOING',
  INVALID_PAYMENT_CODE: 'INVALID_PAYMENT_CODE',
  PAYMENT_NOT_FOUND: 'PAYMENT_NOT_FOUND',
  PAYMENT_ALREADY_PROCESSED: 'PAYMENT_ALREADY_PROCESSED',
  PRICE_NOT_MATCH: 'PRICE_NOT_MATCH',
  PAYMENT_EXPIRED: 'PAYMENT_EXPIRED',
} as const

export type WebhookPaymentStatusType = (typeof WebhookPaymentStatus)[keyof typeof WebhookPaymentStatus]

export const generateCancelPaymentJobId = (paymentId: number): string => {
  return `paymentId-${paymentId}`
}

export const getPaymentExpiresAt = (createdAt: Date, expireMs: number): Date => {
  return new Date(createdAt.getTime() + expireMs)
}

export const isPaymentExpired = (createdAt: Date, now: Date, expireMs: number): boolean => {
  return now.getTime() >= createdAt.getTime() + expireMs
}
