import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { MessageResDTO } from 'src/shared/dtos/res.dto'
import {
  CreateLanguageBodyDTO,
  GetLanguageDetailResDTO,
  GetLanguageParamsDTO,
  GetLanguagesResDTO,
  UpdateLanguageBodyDTO,
} from './language.dto'
import { LanguageService } from './language.service'

@ApiTags('Languages')
@ApiBearerAuth()
@Controller('languages')
export class LanguageController {
  constructor(private readonly languageService: LanguageService) {}

  @Get()
  @ApiOperation({ summary: 'Get all languages' })
  @ZodSerializerDto(GetLanguagesResDTO)
  @ResponseMessage('Languages fetched successfully')
  findAll() {
    return this.languageService.findAll()
  }

  @Get(':languageId')
  @ApiOperation({ summary: 'Get language detail by id' })
  @ZodSerializerDto(GetLanguageDetailResDTO)
  @ResponseMessage('Language fetched successfully')
  findById(@Param() params: GetLanguageParamsDTO) {
    return this.languageService.findById(params.languageId)
  }

  @Post()
  @ApiOperation({ summary: 'Create a new language' })
  @ZodSerializerDto(GetLanguageDetailResDTO)
  @ResponseMessage('Language created successfully')
  create(@Body() body: CreateLanguageBodyDTO, @ActiveUser('userId') userId: number) {
    return this.languageService.create({
      data: body,
      createdById: userId,
    })
  }

  @Put(':languageId')
  @ApiOperation({ summary: 'Update a language name' })
  @ZodSerializerDto(GetLanguageDetailResDTO)
  @ResponseMessage('Language updated successfully')
  update(
    @Body() body: UpdateLanguageBodyDTO,
    @Param() params: GetLanguageParamsDTO,
    @ActiveUser('userId') userId: number,
  ) {
    return this.languageService.update({
      data: body,
      id: params.languageId,
      updatedById: userId,
    })
  }

  @Delete(':languageId')
  @ApiOperation({ summary: 'Delete a language' })
  @ZodSerializerDto(MessageResDTO)
  @ResponseMessage('Language deleted successfully')
  delete(@Param() params: GetLanguageParamsDTO) {
    return this.languageService.delete(params.languageId)
  }
}
