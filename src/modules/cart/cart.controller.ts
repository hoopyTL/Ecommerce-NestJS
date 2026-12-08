import { Controller, Get, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CartService } from './cart.service'
import { GetCartQueryDTO, GetCartResDTO } from './cart.dto'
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
}
