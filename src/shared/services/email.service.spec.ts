import { Logger } from '@nestjs/common'
import { envConfig } from 'src/shared/config/env.config'
import { EmailService } from './email.service'

describe('EmailService', () => {
  const originalNodeEnv = envConfig.NODE_ENV
  const originalResendApiKey = envConfig.RESEND_API_KEY

  afterEach(() => {
    envConfig.NODE_ENV = originalNodeEnv
    envConfig.RESEND_API_KEY = originalResendApiKey
    jest.restoreAllMocks()
  })

  it('throws and logs error without leaking OTP code when RESEND_API_KEY is missing in production', async () => {
    envConfig.RESEND_API_KEY = ''
    envConfig.NODE_ENV = 'production'

    const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation()
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const service = new EmailService()

    await expect(service.sendOTP({ email: 'buyer@example.com', code: '482910' })).rejects.toThrow(
      'RESEND_API_KEY is not configured in production',
    )

    expect(warnSpy).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledTimes(1)
    const serializedLogArgs = JSON.stringify(errorSpy.mock.calls)
    expect(serializedLogArgs).not.toContain('482910')
    expect(serializedLogArgs).toContain('buyer@example.com')
  })

  it('keeps local console warning fallback when RESEND_API_KEY is missing in development', async () => {
    envConfig.RESEND_API_KEY = ''
    envConfig.NODE_ENV = 'development'

    const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation()
    const warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation()
    const service = new EmailService()

    await expect(service.sendOTP({ email: 'dev@example.com', code: '123456' })).resolves.toBeUndefined()

    expect(errorSpy).not.toHaveBeenCalled()
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(String(warnSpy.mock.calls[0]?.[0])).toContain('123456')
  })
})
