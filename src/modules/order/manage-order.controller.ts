import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { ManageOrderService } from './manage-order.service'
import {
  GetManageOrderListQueryDTO,
  GetOrderDetailResDTO,
  GetOrderListResDTO,
  GetOrderParamsDTO,
  UpdateOrderStatusBodyDTO,
  UpdateOrderStatusResDTO,
} from './order.dto'

@ApiTags('Manage Orders')
@ApiBearerAuth()
@Controller('manage-orders')
export class ManageOrderController {
  constructor(private readonly manageOrderService: ManageOrderService) {}

  @Get()
  @ApiOperation({
    summary: 'Get paginated orders for shop operations or platform administration',
    description:
      'Verifies ADMIN role live against PostgreSQL. Sellers are scoped to shopId = actorUserId (passing another shopId returns 403). Admins can filter freely by shopId, userId, and status.',
  })
  @ZodSerializerDto(GetOrderListResDTO)
  @ResponseMessage('Manage orders fetched successfully')
  list(@ActiveUser('userId') actorUserId: number, @Query() query: GetManageOrderListQueryDTO) {
    return this.manageOrderService.list({ query, actorUserId })
  }

  @Get(':orderId')
  @ApiOperation({
    summary: 'Get order detail for shop operations or platform administration',
    description:
      'Returns frozen SKU snapshots and payment summary. Sellers only access orders where order.shopId === actorUserId (wrong shop or shopId === null returns 404 Error.OrderNotFound).',
  })
  @ZodSerializerDto(GetOrderDetailResDTO)
  @ResponseMessage('Manage order detail fetched successfully')
  getDetail(@Param() params: GetOrderParamsDTO, @ActiveUser('userId') actorUserId: number) {
    return this.manageOrderService.getDetail({ orderId: params.orderId, actorUserId })
  }

  @Patch(':orderId/status')
  @ApiOperation({
    summary: 'Transition order status according to the valid order lifecycle matrix',
    description:
      'Valid transitions: PENDING_PAYMENT -> CANCELLED (Admin only, Option B cancels all PENDING_PAYMENT orders sharing paymentId, sets Payment=FAILED, restores stock), PENDING_PICKUP -> PENDING_DELIVERY, PENDING_PICKUP -> CANCELLED (single-order cancel + stock restore, preserves Payment=SUCCESS), PENDING_DELIVERY -> DELIVERED, DELIVERED -> RETURNED (no auto stock restore). Manual PENDING_PAYMENT -> PENDING_PICKUP is rejected with 400.',
  })
  @ZodSerializerDto(UpdateOrderStatusResDTO)
  @ResponseMessage('Order status updated successfully')
  updateStatus(
    @Param() params: GetOrderParamsDTO,
    @Body() body: UpdateOrderStatusBodyDTO,
    @ActiveUser('userId') actorUserId: number,
  ) {
    return this.manageOrderService.updateStatus({ orderId: params.orderId, status: body.status, actorUserId })
  }
}
