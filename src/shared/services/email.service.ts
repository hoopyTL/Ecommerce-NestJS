import { Injectable, Logger } from '@nestjs/common'
import { Resend } from 'resend'
import { envConfig } from '../config/env.config'

export interface SendOTPEmailPayload {
  email: string
  code: string
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name)
  private readonly resend: Resend | null

  constructor() {
    this.resend = envConfig.RESEND_API_KEY ? new Resend(envConfig.RESEND_API_KEY) : null
  }

  async sendOTP(payload: SendOTPEmailPayload): Promise<void> {
    if (!this.resend) {
      if (envConfig.NODE_ENV === 'production') {
        this.logger.error({ email: payload.email }, 'RESEND_API_KEY is not configured in production')
        throw new Error('RESEND_API_KEY is not configured in production')
      }

      this.logger.warn(
        `RESEND_API_KEY is not configured. OTP for local dev -> email: ${payload.email}, code: ${payload.code}`,
      )
      return
    }

    const { error } = await this.resend.emails.send({
      from: envConfig.RESEND_FROM_EMAIL,
      to: [payload.email],
      subject: `[${envConfig.APP_NAME}] Your Verification Code`,
      html: this.buildOTPHtml(payload.code),
    })

    if (error) {
      this.logger.error(`Failed to send OTP email to ${payload.email}: ${error.message}`)
      throw new Error(`Failed to send OTP email: ${error.message}`)
    }
  }

  private buildOTPHtml(code: string): string {
    return `
      <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
        <h2 style="margin: 0 0 12px; color: #111827;">Verification Code</h2>
        <p style="margin: 0 0 16px; color: #4b5563;">Use the OTP code below to verify your email address. This code expires in <strong>${envConfig.OTP_EXPIRES_IN}</strong>.</p>
        <div style="font-size: 32px; font-weight: bold; letter-spacing: 8px; text-align: center; padding: 16px; background: #f3f4f6; border-radius: 6px; color: #111827;">
          ${code}
        </div>
        <p style="margin: 16px 0 0; font-size: 12px; color: #9ca3af;">If you did not request this code, please ignore this email.</p>
      </div>
    `
  }
}
