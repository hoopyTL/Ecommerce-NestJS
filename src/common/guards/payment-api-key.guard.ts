import { Request } from 'express'
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common'
import { PaymentNotConfiguredException, InvalidPaymentAPIKeyException } from 'src/modules/payment/payment.error'
import { envConfig } from 'src/shared/config/env.config'
import { createHash, timingSafeEqual } from 'crypto'

@Injectable()
export class PaymentAPIKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    // 1. Validate payment api key is configured
    const expectedApiKey = envConfig.PAYMENT_API_KEY.trim()
    if (expectedApiKey === '') {
      throw PaymentNotConfiguredException
    }

    // 2. Extract HTTP request headers
    const request = context.switchToHttp().getRequest<Request>()

    const authHeader = request.headers.authorization

    // 3. Parse authorization header
    const match = typeof authHeader === 'string' ? /^Apikey\s+(\S+)$/i.exec(authHeader.trim()) : null
    if (!match) {
      throw InvalidPaymentAPIKeyException
    }

    // 4. Normalize both keys to 32-byte hashes
    const expectedHash = createHash('sha256').update(expectedApiKey, 'utf8').digest()

    const providedHash = createHash('sha256').update(match[1], 'utf8').digest()

    // 5. Timing-safe comparison
    if (!timingSafeEqual(expectedHash, providedHash)) {
      throw InvalidPaymentAPIKeyException
    }

    return true
  }
}
