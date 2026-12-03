import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { MessageResDTO } from 'src/shared/dtos/res.dto'
import {
  CreateCategoryTranslationBodyDTO,
  GetCategoryTranslationDetailResDTO,
  GetCategoryTranslationParamsDTO,
  UpdateCategoryTranslationBodyDTO,
} from './category-translation.dto'
import { CategoryTranslationService } from './category-translation.service'

@ApiTags('Category Translations')
@ApiBearerAuth()
@Controller('category-translations')
export class CategoryTranslationController {
  constructor(private readonly categoryTranslationService: CategoryTranslationService) {}

  @Get(':categoryTranslationId')
  @ApiOperation({ summary: 'Get category translation detail by id' })
  @ZodSerializerDto(GetCategoryTranslationDetailResDTO)
  @ResponseMessage('Category translation fetched successfully')
  findById(@Param() params: GetCategoryTranslationParamsDTO) {
    return this.categoryTranslationService.findById(params.categoryTranslationId)
  }

  @Post()
  @ApiOperation({ summary: 'Create a new category translation' })
  @ZodSerializerDto(GetCategoryTranslationDetailResDTO)
  @ResponseMessage('Category translation created successfully')
  create(@Body() body: CreateCategoryTranslationBodyDTO, @ActiveUser('userId') userId: number) {
    return this.categoryTranslationService.create({
      data: body,
      createdById: userId,
    })
  }

  @Put(':categoryTranslationId')
  @ApiOperation({ summary: 'Update a category translation by id' })
  @ZodSerializerDto(GetCategoryTranslationDetailResDTO)
  @ResponseMessage('Category translation updated successfully')
  update(
    @Body() body: UpdateCategoryTranslationBodyDTO,
    @Param() params: GetCategoryTranslationParamsDTO,
    @ActiveUser('userId') userId: number,
  ) {
    return this.categoryTranslationService.update({
      id: params.categoryTranslationId,
      data: body,
      updatedById: userId,
    })
  }

  @Delete(':categoryTranslationId')
  @ApiOperation({ summary: 'Soft delete a category translation by id' })
  @ZodSerializerDto(MessageResDTO)
  @ResponseMessage('Category translation deleted successfully')
  delete(@Param() params: GetCategoryTranslationParamsDTO, @ActiveUser('userId') userId: number) {
    return this.categoryTranslationService.delete({
      id: params.categoryTranslationId,
      deletedById: userId,
    })
  }
}
