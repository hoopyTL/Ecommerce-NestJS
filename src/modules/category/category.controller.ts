import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { I18nLang } from 'nestjs-i18n'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { IsPublic } from 'src/common/decorators/is-public.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { MessageResDTO } from 'src/shared/dtos/res.dto'
import {
  CategoryResDTO,
  CreateCategoryBodyDTO,
  GetAllCategoriesQueryDTO,
  GetAllCategoriesResDTO,
  GetCategoryDetailResDTO,
  GetCategoryParamsDTO,
  UpdateCategoryBodyDTO,
} from './category.dto'
import { CategoryService } from './category.service'

@ApiTags('Categories')
@Controller('categories')
export class CategoryController {
  constructor(private readonly categoryService: CategoryService) {}

  @Get()
  @IsPublic()
  @ApiOperation({ summary: 'Get categories by parentCategoryId (or root categories) with translations' })
  @ZodSerializerDto(GetAllCategoriesResDTO)
  @ResponseMessage('Categories fetched successfully')
  findAll(@Query() query: GetAllCategoriesQueryDTO, @I18nLang() lang: string) {
    return this.categoryService.findAll({
      parentCategoryId: query.parentCategoryId,
      languageId: lang,
    })
  }

  @Get(':categoryId')
  @IsPublic()
  @ApiOperation({ summary: 'Get category detail by id with translations' })
  @ZodSerializerDto(GetCategoryDetailResDTO)
  @ResponseMessage('Category fetched successfully')
  findById(@Param() params: GetCategoryParamsDTO, @I18nLang() lang: string) {
    return this.categoryService.findById(params.categoryId, lang)
  }

  @Post()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a new category' })
  @ZodSerializerDto(CategoryResDTO)
  @ResponseMessage('Category created successfully')
  create(@Body() body: CreateCategoryBodyDTO, @ActiveUser('userId') userId: number) {
    return this.categoryService.create({
      data: body,
      createdById: userId,
    })
  }

  @Put(':categoryId')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a category by id' })
  @ZodSerializerDto(CategoryResDTO)
  @ResponseMessage('Category updated successfully')
  update(
    @Body() body: UpdateCategoryBodyDTO,
    @Param() params: GetCategoryParamsDTO,
    @ActiveUser('userId') userId: number,
  ) {
    return this.categoryService.update({
      id: params.categoryId,
      data: body,
      updatedById: userId,
    })
  }

  @Delete(':categoryId')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Soft delete a category, its direct children, and their translations' })
  @ZodSerializerDto(MessageResDTO)
  @ResponseMessage('Category deleted successfully')
  delete(@Param() params: GetCategoryParamsDTO, @ActiveUser('userId') userId: number) {
    return this.categoryService.delete({
      id: params.categoryId,
      deletedById: userId,
    })
  }
}
