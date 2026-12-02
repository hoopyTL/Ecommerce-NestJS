import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { I18nLang } from 'nestjs-i18n'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { IsPublic } from 'src/common/decorators/is-public.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { PaginationQueryDTO } from 'src/shared/dtos/request.dto'
import { MessageResDTO } from 'src/shared/dtos/res.dto'
import {
  BrandResDTO,
  CreateBrandBodyDTO,
  GetBrandDetailResDTO,
  GetBrandParamsDTO,
  GetBrandsResDTO,
  UpdateBrandBodyDTO,
} from './brand.dto'
import { BrandService } from './brand.service'

@ApiTags('Brands')
@Controller('brands')
export class BrandController {
  constructor(private readonly brandService: BrandService) {}

  @Get()
  @IsPublic()
  @ApiOperation({ summary: 'Get paginated list of brands with translations' })
  @ZodSerializerDto(GetBrandsResDTO)
  @ResponseMessage('Brands fetched successfully')
  list(@Query() query: PaginationQueryDTO, @I18nLang() lang: string) {
    return this.brandService.list(
      {
        page: query.page,
        limit: query.limit,
      },
      lang,
    )
  }

  @Get(':brandId')
  @IsPublic()
  @ApiOperation({ summary: 'Get brand detail by id with translations' })
  @ZodSerializerDto(GetBrandDetailResDTO)
  @ResponseMessage('Brand fetched successfully')
  findById(@Param() params: GetBrandParamsDTO, @I18nLang() lang: string) {
    return this.brandService.findById(params.brandId, lang)
  }

  @Post()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a new brand' })
  @ZodSerializerDto(BrandResDTO)
  @ResponseMessage('Brand created successfully')
  create(@Body() body: CreateBrandBodyDTO, @ActiveUser('userId') userId: number) {
    return this.brandService.create({
      data: body,
      createdById: userId,
    })
  }

  @Put(':brandId')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a brand by id' })
  @ZodSerializerDto(BrandResDTO)
  @ResponseMessage('Brand updated successfully')
  update(@Body() body: UpdateBrandBodyDTO, @Param() params: GetBrandParamsDTO, @ActiveUser('userId') userId: number) {
    return this.brandService.update({
      id: params.brandId,
      data: body,
      updatedById: userId,
    })
  }

  @Delete(':brandId')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Soft delete a brand and its translations' })
  @ZodSerializerDto(MessageResDTO)
  @ResponseMessage('Brand deleted successfully')
  delete(@Param() params: GetBrandParamsDTO, @ActiveUser('userId') userId: number) {
    return this.brandService.delete({
      id: params.brandId,
      deletedById: userId,
    })
  }
}
