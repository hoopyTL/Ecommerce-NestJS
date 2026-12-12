import { Controller, Get, Param } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { GetPaymentDetailResDTO, GetPaymentParamsDTO } from './payment.dto'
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
}
