import { ExecutionContext, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { envConfig } from 'src/shared/config/env.config'
import { PaymentAPIKeyGuard } from './payment-api-key.guard'

describe('PaymentAPIKeyGuard', () => {
  const originalPaymentApiKey = envConfig.PAYMENT_API_KEY
  let guard: PaymentAPIKeyGuard

  const createMockContext = (authorization?: string): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({
          headers: authorization !== undefined ? { authorization } : {},
        }),
      }),
    }) as unknown as ExecutionContext

  beforeEach(() => {
    guard = new PaymentAPIKeyGuard()
    envConfig.PAYMENT_API_KEY = 'super-secret-sepay-api-key-2026'
  })

  afterAll(() => {
    envConfig.PAYMENT_API_KEY = originalPaymentApiKey
  })

  it('throws 503 Error.PaymentNotConfigured when PAYMENT_API_KEY is empty or whitespace', () => {
    envConfig.PAYMENT_API_KEY = ''
    expect(() => guard.canActivate(createMockContext('Apikey anything'))).toThrow(ServiceUnavailableException)

    try {
      guard.canActivate(createMockContext('Apikey anything'))
    } catch (error) {
      expect(error).toBeInstanceOf(ServiceUnavailableException)
      expect((error as ServiceUnavailableException).message).toBe('Error.PaymentNotConfigured')
    }

    envConfig.PAYMENT_API_KEY = '   '
    expect(() => guard.canActivate(createMockContext('Apikey anything'))).toThrow(ServiceUnavailableException)
  })

  it('throws 401 Error.InvalidPaymentAPIKey when Authorization header is missing or malformed', () => {
    const invalidHeaders = [
      undefined,
      '',
      'Bearer super-secret-sepay-api-key-2026',
      'Apikey',
      'Apikey   ',
      'Apikey key with spaces',
      'super-secret-sepay-api-key-2026',
    ]

    for (const header of invalidHeaders) {
      try {
        guard.canActivate(createMockContext(header))
        fail(`Expected UnauthorizedException for header: ${String(header)}`)
      } catch (error) {
        expect(error).toBeInstanceOf(UnauthorizedException)
        expect((error as UnauthorizedException).message).toBe('Error.InvalidPaymentAPIKey')
      }
    }
  })

  it('throws 401 without RangeError for wrong keys of same length and different lengths', () => {
    const sameLengthWrongKey = 'X'.repeat(envConfig.PAYMENT_API_KEY.length)
    const shorterWrongKey = 'short-key'
    const longerWrongKey = `${envConfig.PAYMENT_API_KEY}-extra-padding-characters`

    for (const key of [sameLengthWrongKey, shorterWrongKey, longerWrongKey]) {
      try {
        guard.canActivate(createMockContext(`Apikey ${key}`))
        fail(`Expected UnauthorizedException for key: ${key}`)
      } catch (error) {
        expect(error).toBeInstanceOf(UnauthorizedException)
        expect((error as UnauthorizedException).message).toBe('Error.InvalidPaymentAPIKey')
      }
    }
  })

  it('returns true for exact matching API key with Apikey scheme (case-insensitive)', () => {
    expect(guard.canActivate(createMockContext(`Apikey ${envConfig.PAYMENT_API_KEY}`))).toBe(true)
    expect(guard.canActivate(createMockContext(`apikey   ${envConfig.PAYMENT_API_KEY}  `))).toBe(true)
    expect(guard.canActivate(createMockContext(`APIKEY ${envConfig.PAYMENT_API_KEY}`))).toBe(true)
  })
})
