import { NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { OrderStatus } from 'src/shared/constants/order.constant'
import { PaymentStatus, WebhookPaymentStatus } from 'src/shared/constants/payment.constant'
import { InvalidPaymentAPIKeyException, PaymentNotConfiguredException, PaymentNotFoundException } from './payment.error'
import {
  GetPaymentDetailResSchema,
  GetPaymentParamsSchema,
  MAX_INT4,
  WebhookPaymentBodySchema,
  WebhookPaymentResSchema,
} from './payment.model'

describe('Payment errors and Zod schemas', () => {
  describe('payment.error.ts', () => {
    it('defines 401, 503, and 404 exceptions with standard Error.<Key> messages', () => {
      expect(InvalidPaymentAPIKeyException).toBeInstanceOf(UnauthorizedException)
      expect(InvalidPaymentAPIKeyException.getStatus()).toBe(401)
      expect(InvalidPaymentAPIKeyException.message).toBe('Error.InvalidPaymentAPIKey')

      expect(PaymentNotConfiguredException).toBeInstanceOf(ServiceUnavailableException)
      expect(PaymentNotConfiguredException.getStatus()).toBe(503)
      expect(PaymentNotConfiguredException.message).toBe('Error.PaymentNotConfigured')

      expect(PaymentNotFoundException).toBeInstanceOf(NotFoundException)
      expect(PaymentNotFoundException.getStatus()).toBe(404)
      expect(PaymentNotFoundException.message).toBe('Error.PaymentNotFound')
    })
  })

  describe('GetPaymentParamsSchema', () => {
    it('coerces valid positive integer paymentId within MAX_INT4', () => {
      expect(GetPaymentParamsSchema.parse({ paymentId: '105' })).toEqual({ paymentId: 105 })
      expect(GetPaymentParamsSchema.parse({ paymentId: String(MAX_INT4) })).toEqual({
        paymentId: MAX_INT4,
      })
    })

    it('rejects non-positive, non-integer, INT4 overflow, and unknown keys (.strict)', () => {
      expect(GetPaymentParamsSchema.safeParse({ paymentId: '0' }).success).toBe(false)
      expect(GetPaymentParamsSchema.safeParse({ paymentId: '-5' }).success).toBe(false)
      expect(GetPaymentParamsSchema.safeParse({ paymentId: '1.5' }).success).toBe(false)
      expect(GetPaymentParamsSchema.safeParse({ paymentId: String(MAX_INT4 + 1) }).success).toBe(false)
      expect(GetPaymentParamsSchema.safeParse({ paymentId: '10', extra: 'x' }).success).toBe(false)
    })
  })

  describe('WebhookPaymentBodySchema', () => {
    const validSePayPayload = {
      id: 92704,
      gateway: 'Vietcombank',
      transactionDate: '2026-12-11 14:02:37',
      accountNumber: '0123499999',
      code: null,
      content: 'chuyen tien mua hang DH105',
      transferType: 'in',
      transferAmount: 500_000,
      accumulated: 19_077_000,
      subAccount: null,
      referenceCode: 'MBVCB.3278907687',
      description: 'SMS raw content',
    }

    it('accepts valid SePay payload, preserves transactionDate as string (no Date transform), accepts accumulated: null, and allows unknown extra fields', () => {
      const parsed = WebhookPaymentBodySchema.parse({
        ...validSePayPayload,
        accumulated: null,
        referenceCode: '',
        extraGatewayMeta: 'sepay-future-field',
      })

      expect(typeof parsed.transactionDate).toBe('string')
      expect(parsed.transactionDate).toBe('2026-12-11 14:02:37')
      expect(parsed.accumulated).toBeNull()
      expect(parsed.transferType).toBe('in')
    })

    it('accepts omitted accumulated and ISO-8601 transactionDate', () => {
      const { accumulated: _omitted, ...withoutAccumulated } = validSePayPayload
      void _omitted
      const parsed = WebhookPaymentBodySchema.parse({
        ...withoutAccumulated,
        transactionDate: '2026-12-11T07:02:37.000Z',
        transferType: 'out',
      })

      expect(parsed.accumulated).toBeUndefined()
      expect(parsed.transactionDate).toBe('2026-12-11T07:02:37.000Z')
    })

    it('rejects invalid transactionDate rollover, invalid transferType, bad amounts, and blank gateway', () => {
      expect(
        WebhookPaymentBodySchema.safeParse({
          ...validSePayPayload,
          transactionDate: '2026-02-31 12:00:00',
        }).success,
      ).toBe(false)
      expect(WebhookPaymentBodySchema.safeParse({ ...validSePayPayload, transferType: 'other' }).success).toBe(false)
      expect(WebhookPaymentBodySchema.safeParse({ ...validSePayPayload, transferAmount: 0 }).success).toBe(false)
      expect(
        WebhookPaymentBodySchema.safeParse({
          ...validSePayPayload,
          transferAmount: MAX_INT4 + 1,
        }).success,
      ).toBe(false)
      expect(WebhookPaymentBodySchema.safeParse({ ...validSePayPayload, accumulated: -1 }).success).toBe(false)
      expect(WebhookPaymentBodySchema.safeParse({ ...validSePayPayload, accumulated: MAX_INT4 + 1 }).success).toBe(
        false,
      )
      expect(WebhookPaymentBodySchema.safeParse({ ...validSePayPayload, gateway: '   ' }).success).toBe(false)
      expect(WebhookPaymentBodySchema.safeParse({ ...validSePayPayload, id: 0 }).success).toBe(false)
    })
  })

  describe('WebhookPaymentResSchema & GetPaymentDetailResSchema', () => {
    it('requires success literal true on WebhookPaymentResSchema', () => {
      expect(
        WebhookPaymentResSchema.parse({
          success: true,
          status: WebhookPaymentStatus.PROCESSED,
          message: 'Payment processed successfully',
        }),
      ).toEqual({
        success: true,
        status: WebhookPaymentStatus.PROCESSED,
        message: 'Payment processed successfully',
      })

      expect(
        WebhookPaymentResSchema.safeParse({
          success: false,
          status: WebhookPaymentStatus.PROCESSED,
          message: 'Nope',
        }).success,
      ).toBe(false)
    })

    it('serializes GetPaymentDetailResSchema safely when order.shopId is null', () => {
      const now = new Date('2026-12-11T00:00:00.000Z')
      const expiresAt = new Date('2026-12-12T00:00:00.000Z')

      const parsed = GetPaymentDetailResSchema.parse({
        id: 105,
        status: PaymentStatus.PENDING,
        paymentCode: 'DH105',
        totalAmount: 500_000,
        expiresAt,
        createdAt: now,
        updatedAt: now,
        orders: [
          {
            id: 10,
            shopId: null,
            status: OrderStatus.PENDING_PAYMENT,
            totalAmount: 500_000,
            createdAt: now,
          },
        ],
      })

      expect(parsed.orders[0].shopId).toBeNull()
    })
  })
})
