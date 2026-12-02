import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { MessageResDTO } from 'src/shared/dtos/res.dto'
import {
  CreateBrandTranslationBodyDTO,
  GetBrandTranslationDetailResDTO,
  GetBrandTranslationParamsDTO,
  UpdateBrandTranslationBodyDTO,
} from './brand-translation.dto'
import { BrandTranslationService } from './brand-translation.service'

@ApiTags('Brand Translations')
@ApiBearerAuth()
@Controller('brand-translations')
export class BrandTranslationController {
  constructor(private readonly brandTranslationService: BrandTranslationService) {}

  @Get(':brandTranslationId')
  @ApiOperation({ summary: 'Get brand translation detail by id' })
  @ZodSerializerDto(GetBrandTranslationDetailResDTO)
  @ResponseMessage('Brand translation fetched successfully')
  findById(@Param() params: GetBrandTranslationParamsDTO) {
    return this.brandTranslationService.findById(params.brandTranslationId)
  }

  @Post()
  @ApiOperation({ summary: 'Create a new brand translation' })
  @ZodSerializerDto(GetBrandTranslationDetailResDTO)
  @ResponseMessage('Brand translation created successfully')
  create(@Body() body: CreateBrandTranslationBodyDTO, @ActiveUser('userId') userId: number) {
    return this.brandTranslationService.create({
      data: body,
      createdById: userId,
    })
  }

  @Put(':brandTranslationId')
  @ApiOperation({ summary: 'Update a brand translation by id' })
  @ZodSerializerDto(GetBrandTranslationDetailResDTO)
  @ResponseMessage('Brand translation updated successfully')
  update(
    @Body() body: UpdateBrandTranslationBodyDTO,
    @Param() params: GetBrandTranslationParamsDTO,
    @ActiveUser('userId') userId: number,
  ) {
    return this.brandTranslationService.update({
      id: params.brandTranslationId,
      data: body,
      updatedById: userId,
    })
  }

  @Delete(':brandTranslationId')
  @ApiOperation({ summary: 'Soft delete a brand translation by id' })
  @ZodSerializerDto(MessageResDTO)
  @ResponseMessage('Brand translation deleted successfully')
  delete(@Param() params: GetBrandTranslationParamsDTO, @ActiveUser('userId') userId: number) {
    return this.brandTranslationService.delete({
      id: params.brandTranslationId,
      deletedById: userId,
    })
  }
}
