import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import {
  CancelOrderResDTO,
  CreateOrderBodyDTO,
  CreateOrderResDTO,
  GetOrderDetailResDTO,
  GetOrderListQueryDTO,
  GetOrderListResDTO,
  GetOrderParamsDTO,
} from './order.dto'
import { OrderService } from './order.service'

@ApiTags('Orders')
@ApiBearerAuth()
@Controller('orders')
export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of orders placed by the current buyer' })
  @ZodSerializerDto(GetOrderListResDTO)
  @ResponseMessage('Orders fetched successfully')
  list(@ActiveUser('userId') userId: number, @Query() query: GetOrderListQueryDTO) {
    return this.orderService.list({ userId, query })
  }

  @Get(':orderId')
  @ApiOperation({ summary: 'Get order detail (frozen SKU snapshots and payment summary) for the current buyer' })
  @ZodSerializerDto(GetOrderDetailResDTO)
  @ResponseMessage('Order detail fetched successfully')
  getDetail(@Param() params: GetOrderParamsDTO, @ActiveUser('userId') userId: number) {
    return this.orderService.getDetail({ orderId: params.orderId, userId })
  }

  @Post()
  @ApiOperation({
    summary: 'Checkout selected cart items across one or multiple shops',
    description:
      'Creates 1 Payment (PENDING) and 1 Order (PENDING_PAYMENT) per shop atomically inside a single transaction under advisory lock 1001, decrements SKU stock in skuId ASC order (rolling back all decrements if any SKU lacks stock), freezes ProductSKUSnapshot records, and deletes only the checked-out CartItem rows.',
  })
  @ZodSerializerDto(CreateOrderResDTO)
  @ResponseMessage('Orders created successfully')
  create(@Body() body: CreateOrderBodyDTO, @ActiveUser('userId') userId: number) {
    return this.orderService.create({ userId, body })
  }

  @Put(':orderId/cancel')
  @ApiOperation({
    summary: 'Cancel a pending-payment order and its entire payment session',
    description:
      'Option B: cancelling any PENDING_PAYMENT order owned by the buyer atomically cancels all PENDING_PAYMENT orders sharing the same paymentId under a one-way lock (Payment FOR UPDATE -> Orders ORDER BY id ASC FOR UPDATE), transitions Payment.status from PENDING to FAILED, and restores SKU.stock in skuId ASC order.',
  })
  @ZodSerializerDto(CancelOrderResDTO)
  @ResponseMessage('Order cancelled successfully')
  cancel(@Param() params: GetOrderParamsDTO, @ActiveUser('userId') userId: number) {
    return this.orderService.cancel({ orderId: params.orderId, userId })
  }
}
