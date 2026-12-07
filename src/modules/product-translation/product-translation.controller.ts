import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { MessageResDTO } from 'src/shared/dtos/res.dto'
import {
  CreateProductTranslationBodyDTO,
  GetProductTranslationDetailResDTO,
  GetProductTranslationParamsDTO,
  UpdateProductTranslationBodyDTO,
} from './product-translation.dto'
import { ProductTranslationService } from './product-translation.service'

@ApiTags('Product Translations')
@ApiBearerAuth()
@Controller('product-translations')
export class ProductTranslationController {
  constructor(private readonly productTranslationService: ProductTranslationService) {}

  @Get(':productTranslationId')
  @ApiOperation({ summary: 'Get product translation detail by id' })
  @ZodSerializerDto(GetProductTranslationDetailResDTO)
  @ResponseMessage('Product translation fetched successfully')
  findById(@Param() params: GetProductTranslationParamsDTO, @ActiveUser('userId') userId: number) {
    return this.productTranslationService.findById({
      id: params.productTranslationId,
      actorUserId: userId,
    })
  }

  @Post()
  @ApiOperation({ summary: 'Create a new product translation' })
  @ZodSerializerDto(GetProductTranslationDetailResDTO)
  @ResponseMessage('Product translation created successfully')
  create(@Body() body: CreateProductTranslationBodyDTO, @ActiveUser('userId') userId: number) {
    return this.productTranslationService.create({
      data: body,
      createdById: userId,
    })
  }

  @Put(':productTranslationId')
  @ApiOperation({ summary: 'Update a product translation by id' })
  @ZodSerializerDto(GetProductTranslationDetailResDTO)
  @ResponseMessage('Product translation updated successfully')
  update(
    @Body() body: UpdateProductTranslationBodyDTO,
    @Param() params: GetProductTranslationParamsDTO,
    @ActiveUser('userId') userId: number,
  ) {
    return this.productTranslationService.update({
      id: params.productTranslationId,
      data: body,
      updatedById: userId,
    })
  }

  @Delete(':productTranslationId')
  @ApiOperation({ summary: 'Soft delete a product translation by id' })
  @ZodSerializerDto(MessageResDTO)
  @ResponseMessage('Product translation deleted successfully')
  delete(@Param() params: GetProductTranslationParamsDTO, @ActiveUser('userId') userId: number) {
    return this.productTranslationService.delete({
      id: params.productTranslationId,
      deletedById: userId,
    })
  }
}
