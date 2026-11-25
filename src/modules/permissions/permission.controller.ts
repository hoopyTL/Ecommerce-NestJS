import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { PaginationQueryDTO } from 'src/shared/dtos/request.dto'
import { MessageResDTO } from 'src/shared/dtos/res.dto'
import {
  CreatePermissionBodyDTO,
  GetPermissionDetailResDTO,
  GetPermissionParamsDTO,
  GetPermissionsResDTO,
  UpdatePermissionBodyDTO,
} from './permission.dto'
import { PermissionService } from './permission.service'

@ApiTags('Permissions')
@ApiBearerAuth()
@Controller('permissions')
export class PermissionController {
  constructor(private readonly permissionService: PermissionService) {}

  @Get()
  @ApiOperation({ summary: 'Get permissions with pagination' })
  @ZodSerializerDto(GetPermissionsResDTO)
  @ResponseMessage('Permissions fetched successfully')
  list(@Query() query: PaginationQueryDTO) {
    return this.permissionService.list(query)
  }

  @Get(':permissionId')
  @ApiOperation({ summary: 'Get permission detail by id' })
  @ZodSerializerDto(GetPermissionDetailResDTO)
  @ResponseMessage('Permission fetched successfully')
  findById(@Param() params: GetPermissionParamsDTO) {
    return this.permissionService.findById(params.permissionId)
  }

  @Post()
  @ApiOperation({ summary: 'Create a new permission' })
  @ZodSerializerDto(GetPermissionDetailResDTO)
  @ResponseMessage('Permission created successfully')
  create(@Body() body: CreatePermissionBodyDTO, @ActiveUser('userId') userId: number) {
    return this.permissionService.create({ data: body, createdById: userId })
  }

  @Put(':permissionId')
  @ApiOperation({ summary: 'Update a permission' })
  @ZodSerializerDto(GetPermissionDetailResDTO)
  @ResponseMessage('Permission updated successfully')
  update(
    @Body() body: UpdatePermissionBodyDTO,
    @Param() params: GetPermissionParamsDTO,
    @ActiveUser('userId') userId: number,
  ) {
    return this.permissionService.update({ id: params.permissionId, data: body, updatedById: userId })
  }

  @Delete(':permissionId')
  @ApiOperation({ summary: 'Soft delete a permission' })
  @ZodSerializerDto(MessageResDTO)
  @ResponseMessage('Permission deleted successfully')
  delete(@Param() params: GetPermissionParamsDTO, @ActiveUser('userId') userId: number) {
    return this.permissionService.delete({ id: params.permissionId, deletedById: userId })
  }
}
