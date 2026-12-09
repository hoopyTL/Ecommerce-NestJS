import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CartService } from './cart.service'
import {
  AddToCartBodyDTO,
  CartItemResDTO,
  DeleteCartBodyDTO,
  DeleteCartResDTO,
  GetCartItemParamsDTO,
  GetCartQueryDTO,
  GetCartResDTO,
  UpdateCartItemBodyDTO,
} from './cart.dto'
import { ZodSerializerDto } from 'nestjs-zod'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { I18nLang } from 'nestjs-i18n'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'

@ApiTags('Cart')
@ApiBearerAuth()
@Controller('cart')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  @ApiOperation({ summary: 'Get current user cart' })
  @ZodSerializerDto(GetCartResDTO)
  @ResponseMessage('Cart fetched successfully')
  getCart(@ActiveUser('userId') userId: number, @Query() query: GetCartQueryDTO, @I18nLang() lang: string) {
    return this.cartService.getCart({
      userId,
      page: query.page,
      limit: query.limit,
      languageId: lang,
    })
  }

  @Post()
  @ApiOperation({ summary: 'Add SKU to cart or accumulate quantity' })
  @ZodSerializerDto(CartItemResDTO)
  @ResponseMessage('Cart item added successfully')
  addToCart(@Body() body: AddToCartBodyDTO, @ActiveUser('userId') userId: number) {
    return this.cartService.addToCart({ userId, body })
  }

  @Put(':cartItemId')
  @ApiOperation({
    summary:
      'Update cart item quantity or switch SKU within the same product (auto-merges if target SKU already exists in cart)',
    description:
      'Updates the specified cart item. Switching skuId is restricted to active SKUs of the same product (returns 400 Error.DifferentProductSKU otherwise, while still allowing switches away from a soft-deleted SKU of the same product). If target skuId already exists on another cart item of the same user, both rows are locked in id ASC order, merged atomically (target.quantity + quantity <= sku.stock), the old row is deleted, and the merged target cart item (with target id) is returned.',
  })
  @ZodSerializerDto(CartItemResDTO)
  @ResponseMessage('Cart item updated successfully')
  updateCartItem(
    @Param() params: GetCartItemParamsDTO,
    @Body() body: UpdateCartItemBodyDTO,
    @ActiveUser('userId') userId: number,
  ) {
    return this.cartService.updateCartItem({ userId, cartItemId: params.cartItemId, body })
  }

  @Post('delete')
  @ApiOperation({ summary: 'Delete selected cart items' })
  @ZodSerializerDto(DeleteCartResDTO)
  @ResponseMessage('Cart items deleted successfully')
  @HttpCode(HttpStatus.OK)
  deleteCart(@Body() body: DeleteCartBodyDTO, @ActiveUser('userId') userId: number) {
    return this.cartService.deleteCart({ userId, body })
  }
}
