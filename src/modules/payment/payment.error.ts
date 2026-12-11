import { NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'

export const InvalidPaymentAPIKeyException = new UnauthorizedException('Error.InvalidPaymentAPIKey')
export const PaymentNotConfiguredException = new ServiceUnavailableException('Error.PaymentNotConfigured')
export const PaymentNotFoundException = new NotFoundException('Error.PaymentNotFound')
