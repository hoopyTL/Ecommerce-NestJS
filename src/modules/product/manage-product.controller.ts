import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ManageProductService } from './manage-product.service'
import { ZodSerializerDto } from 'nestjs-zod'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import {
  CreateProductBodyDTO,
  GetManageProductsQueryDTO,
  GetProductDetailResDTO,
  GetProductParamsDTO,
  GetProductsResDTO,
  UpdateProductBodyDTO,
} from './product.dto'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { I18nLang } from 'nestjs-i18n'
import { MessageResDTO } from 'src/shared/dtos/res.dto'

@ApiTags('Manage Products')
@ApiBearerAuth()
@Controller('manage-product/products')
export class ManageProductController {
  constructor(private readonly manageProductService: ManageProductService) {}

  @Get()
  @ApiOperation({ summary: 'Get all products (manage)' })
  @ZodSerializerDto(GetProductsResDTO)
  @ResponseMessage('Products fetched successfully')
  list(@Query() query: GetManageProductsQueryDTO, @ActiveUser('userId') userId: number, @I18nLang() lang: string) {
    return this.manageProductService.list({ query, actorUserId: userId, languageId: lang })
  }

  @Get(':productId')
  @ApiOperation({ summary: 'Get product detail' })
  @ZodSerializerDto(GetProductDetailResDTO)
  @ResponseMessage('Product fetched successfully')
  detail(@Param() params: GetProductParamsDTO, @ActiveUser('userId') userId: number, @I18nLang() lang: string) {
    return this.manageProductService.getDetail({ productId: params.productId, actorUserId: userId, languageId: lang })
  }

  @Post()
  @ApiOperation({ summary: 'Create product' })
  @ZodSerializerDto(GetProductDetailResDTO)
  @ResponseMessage('Product created successfully')
  create(@Body() body: CreateProductBodyDTO, @ActiveUser('userId') userId: number, @I18nLang() lang: string) {
    return this.manageProductService.create({ data: body, createdById: userId, languageId: lang })
  }

  @Put(':productId')
  @ApiOperation({ summary: 'Update product' })
  @ZodSerializerDto(GetProductDetailResDTO)
  @ResponseMessage('Product updated successfully')
  update(
    @Param() params: GetProductParamsDTO,
    @Body() body: UpdateProductBodyDTO,
    @ActiveUser('userId') userId: number,
    @I18nLang() lang: string,
  ) {
    return this.manageProductService.update({
      id: params.productId,
      data: body,
      updatedById: userId,
      languageId: lang,
    })
  }

  @Delete(':productId')
  @ApiOperation({ summary: 'Delete product' })
  @ZodSerializerDto(MessageResDTO)
  @ResponseMessage('Product deleted successfully')
  delete(@Param() params: GetProductParamsDTO, @ActiveUser('userId') userId: number) {
    return this.manageProductService.delete({ id: params.productId, deletedById: userId })
  }
}
