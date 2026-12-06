import { Controller, Get, Param, Query } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { I18nLang } from 'nestjs-i18n'
import { ZodSerializerDto } from 'nestjs-zod'
import { IsPublic } from 'src/common/decorators/is-public.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { GetProductDetailResDTO, GetProductParamsDTO, GetProductsQueryDTO, GetProductsResDTO } from './product.dto'
import { ProductService } from './product.service'

@ApiTags('Products')
@Controller('products')
export class ProductController {
  constructor(private readonly productService: ProductService) {}

  @Get()
  @IsPublic()
  @ApiOperation({ summary: 'Get paginated list of published products with filters, sorting, and translations' })
  @ZodSerializerDto(GetProductsResDTO)
  @ResponseMessage('Products fetched successfully')
  list(@Query() query: GetProductsQueryDTO, @I18nLang() lang: string) {
    return this.productService.list(query, lang)
  }

  @Get(':productId')
  @IsPublic()
  @ApiOperation({ summary: 'Get published product detail by id with SKUs, brand, categories, and translations' })
  @ZodSerializerDto(GetProductDetailResDTO)
  @ResponseMessage('Product fetched successfully')
  findById(@Param() params: GetProductParamsDTO, @I18nLang() lang: string) {
    return this.productService.getDetail(params.productId, lang)
  }
}
