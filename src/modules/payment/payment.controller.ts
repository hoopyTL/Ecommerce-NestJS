import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common'
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { Request } from 'express'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { IsPublic } from 'src/common/decorators/is-public.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { SkipTransform } from 'src/common/decorators/skip-transform.decorator'
import { PaymentAPIKeyGuard } from 'src/common/guards/payment-api-key.guard'
import { GetPaymentDetailResDTO, GetPaymentParamsDTO, WebhookPaymentBodyDTO, WebhookPaymentResDTO } from './payment.dto'
import { PaymentService } from './payment.service'

@ApiTags('Payments')
@Controller('payment')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @Get(':paymentId')
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Get payment session detail for QR display and status polling (Owner or Admin)',
    description:
      'Returns payment code, snapshot-based session totalAmount, expiresAt, and order summaries. Uses live DB admin check and returns 404 for non-owners to prevent payment ID enumeration.',
  })
  @ZodSerializerDto(GetPaymentDetailResDTO)
  @ResponseMessage('Payment detail fetched successfully')
  getDetail(@Param() params: GetPaymentParamsDTO, @ActiveUser('userId') userId: number) {
    return this.paymentService.getDetail({ paymentId: params.paymentId, actorUserId: userId })
  }

  @Post('receiver')
  @IsPublic()
  @SkipThrottle()
  @UseGuards(PaymentAPIKeyGuard)
  @SkipTransform()
  @HttpCode(HttpStatus.OK)
  @ApiHeader({
    name: 'Authorization',
    description: 'SePay webhook authentication header in format: Apikey <PAYMENT_API_KEY>',
    required: true,
  })
  @ApiOperation({
    summary: 'Receive SePay bank transfer webhook (Always-ACK 200 raw top-level JSON)',
    description:
      'Authenticates via PaymentAPIKeyGuard (SHA-256 + timingSafeEqual), bypasses TransformInterceptor via @SkipTransform() to return raw top-level {"success": true, "status": ..., "message": ...}, persists PaymentTransaction atomically, enforces Strict Expiry, and reconciles exact snapshot amount.',
  })
  @ZodSerializerDto(WebhookPaymentResDTO)
  receiver(@Body() body: WebhookPaymentBodyDTO, @Req() req: Request) {
    const rawBody = JSON.stringify(req.body ?? body)
    return this.paymentService.receiver(body, rawBody)
  }
}
