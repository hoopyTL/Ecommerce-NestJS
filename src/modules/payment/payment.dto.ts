import { createZodDto } from 'nestjs-zod'
import {
  GetPaymentDetailResSchema,
  GetPaymentParamsSchema,
  WebhookPaymentBodySchema,
  WebhookPaymentResSchema,
} from './payment.model'

export class GetPaymentParamsDTO extends createZodDto(GetPaymentParamsSchema) {}
export class GetPaymentDetailResDTO extends createZodDto(GetPaymentDetailResSchema) {}
export class WebhookPaymentBodyDTO extends createZodDto(WebhookPaymentBodySchema) {}
export class WebhookPaymentResDTO extends createZodDto(WebhookPaymentResSchema) {}
