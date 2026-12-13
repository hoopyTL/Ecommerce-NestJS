import { getPaymentExpiresAt, isPaymentExpired } from 'src/shared/constants/payment.constant'
import {
  calculateExpectedPaymentAmount,
  extractPaymentId,
  MAX_INT4,
  normalizeOptionalText,
  parseSepayTransactionDate,
} from './payment.helper'

describe('Payment constants & pure helpers', () => {
  describe('getPaymentExpiresAt & isPaymentExpired (canonical >= boundary)', () => {
    const createdAt = new Date('2026-12-11T00:00:00.000Z')
    const expireMs = 86_400_000
    const expectedExpiresAt = new Date('2026-12-12T00:00:00.000Z')

    it('computes expiresAt = createdAt + expireMs', () => {
      expect(getPaymentExpiresAt(createdAt, expireMs).toISOString()).toBe(expectedExpiresAt.toISOString())
    })

    it('returns false at expiresAt - 1ms and true at exact expiresAt and expiresAt + 1ms', () => {
      const oneMsBefore = new Date(expectedExpiresAt.getTime() - 1)
      const exactExpiry = new Date(expectedExpiresAt.getTime())
      const oneMsAfter = new Date(expectedExpiresAt.getTime() + 1)

      expect(isPaymentExpired(createdAt, oneMsBefore, expireMs)).toBe(false)
      expect(isPaymentExpired(createdAt, exactExpiry, expireMs)).toBe(true)
      expect(isPaymentExpired(createdAt, oneMsAfter, expireMs)).toBe(true)
    })
  })

  describe('normalizeOptionalText', () => {
    it('normalizes empty, whitespace-only, null, and undefined to null', () => {
      expect(normalizeOptionalText(null)).toBeNull()
      expect(normalizeOptionalText(undefined)).toBeNull()
      expect(normalizeOptionalText('')).toBeNull()
      expect(normalizeOptionalText('   \t\n  ')).toBeNull()
    })

    it('trims non-empty strings', () => {
      expect(normalizeOptionalText('  MBVCB.3278907687  ')).toBe('MBVCB.3278907687')
    })
  })

  describe('parseSepayTransactionDate', () => {
    it('parses SePay YYYY-MM-DD HH:mm:ss as Vietnam time (UTC+7)', () => {
      const parsed = parseSepayTransactionDate('2026-12-11 14:02:37')
      expect(parsed).toBeInstanceOf(Date)
      expect(parsed?.toISOString()).toBe('2026-12-11T07:02:37.000Z')
    })

    it('parses ISO-8601 strings with explicit timezone (Z or offset)', () => {
      expect(parseSepayTransactionDate('2026-12-11T07:02:37.000Z')?.toISOString()).toBe('2026-12-11T07:02:37.000Z')
      expect(parseSepayTransactionDate('2026-12-11T14:02:37+07:00')?.toISOString()).toBe('2026-12-11T07:02:37.000Z')
      expect(parseSepayTransactionDate('2024-02-29 10:00:00')?.toISOString()).toBe('2024-02-29T03:00:00.000Z')
    })

    it('rejects calendar rollovers and malformed date strings', () => {
      expect(parseSepayTransactionDate('2026-02-31 12:00:00')).toBeNull()
      expect(parseSepayTransactionDate('2026-02-29 10:00:00')).toBeNull()
      expect(parseSepayTransactionDate('2026-04-31 10:00:00')).toBeNull()
      expect(parseSepayTransactionDate('2026-12-11 25:00:00')).toBeNull()
      expect(parseSepayTransactionDate('2026-12-11 12:60:00')).toBeNull()
      expect(parseSepayTransactionDate('2026-02-31T12:00:00Z')).toBeNull()
      expect(parseSepayTransactionDate('not-a-date')).toBeNull()
      expect(parseSepayTransactionDate('')).toBeNull()
    })
  })

  describe('extractPaymentId', () => {
    it('prioritizes code over content and handles case-insensitivity', () => {
      expect(extractPaymentId({ code: 'DH105', content: 'chuyen tien DH999', prefix: 'DH' })).toBe(105)
      expect(extractPaymentId({ code: 'dh42', content: null, prefix: 'DH' })).toBe(42)
    })

    it('falls back to content and matches bank SMS punctuation boundaries', () => {
      expect(extractPaymentId({ code: null, content: 'MBVCB.3278907687.DH105.CT tu 0123', prefix: 'DH' })).toBe(105)
      expect(extractPaymentId({ code: '', content: 'chuyen tien DH88-NGUYEN VAN A', prefix: 'DH' })).toBe(88)
      expect(extractPaymentId({ code: 'INVALID', content: 'thanh toan dh77/CT', prefix: 'DH' })).toBe(77)
      expect(extractPaymentId({ code: null, content: `DH${MAX_INT4}`, prefix: 'DH' })).toBe(MAX_INT4)
    })

    it('rejects attached prefixes/suffixes, zero, negative, and INT4 overflow', () => {
      expect(extractPaymentId({ code: null, content: 'ADH105', prefix: 'DH' })).toBeNull()
      expect(extractPaymentId({ code: null, content: 'DH105ABC', prefix: 'DH' })).toBeNull()
      expect(extractPaymentId({ code: 'DH0', content: null, prefix: 'DH' })).toBeNull()
      expect(extractPaymentId({ code: 'DH0105', content: null, prefix: 'DH' })).toBeNull()
      expect(extractPaymentId({ code: 'DH-5', content: null, prefix: 'DH' })).toBeNull()
      expect(extractPaymentId({ code: `DH${MAX_INT4 + 1}`, content: null, prefix: 'DH' })).toBeNull()
    })

    it('escapes regex metacharacters in custom prefix', () => {
      expect(extractPaymentId({ code: null, content: 'PAY+123 ok', prefix: 'PAY+' })).toBe(123)
      expect(extractPaymentId({ code: null, content: 'PAYY123', prefix: 'PAY+' })).toBeNull()
    })
  })

  describe('calculateExpectedPaymentAmount', () => {
    it('returns 0 for empty snapshots and sums integer prices accurately', () => {
      expect(calculateExpectedPaymentAmount([])).toBe(0)
      expect(
        calculateExpectedPaymentAmount([
          { skuPrice: 250_000, quantity: 2 },
          { skuPrice: 125_000, quantity: 1 },
        ]),
      ).toBe(625_000)
    })

    it('rounds flattened session snapshots once (two 100.4 orders -> 201, preventing 1-unit drift)', () => {
      const order1Snapshots = [{ skuPrice: 100.4, quantity: 1 }]
      const order2Snapshots = [{ skuPrice: 100.4, quantity: 1 }]

      // Summing pre-rounded per-order totals would wrongly give 100 + 100 = 200
      const flattenedSessionTotal = calculateExpectedPaymentAmount([...order1Snapshots, ...order2Snapshots])

      expect(flattenedSessionTotal).toBe(201)
    })
  })
})
