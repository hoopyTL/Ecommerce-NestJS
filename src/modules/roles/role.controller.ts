import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { PaginationQueryDTO } from 'src/shared/dtos/request.dto'
import { MessageResDTO } from 'src/shared/dtos/res.dto'
import { CreateRoleBodyDTO, GetRoleDetailResDTO, GetRoleParamsDTO, GetRolesResDTO, UpdateRoleBodyDTO } from './role.dto'
import { RoleService } from './role.service'

@ApiTags('Roles')
@ApiBearerAuth()
@Controller('roles')
export class RoleController {
  constructor(private readonly roleService: RoleService) {}

  @Get()
  @ApiOperation({ summary: 'Get roles with pagination' })
  @ZodSerializerDto(GetRolesResDTO)
  @ResponseMessage('Roles fetched successfully')
  list(@Query() query: PaginationQueryDTO) {
    return this.roleService.list(query)
  }

  @Get(':roleId')
  @ApiOperation({ summary: 'Get role detail with active permissions' })
  @ZodSerializerDto(GetRoleDetailResDTO)
  @ResponseMessage('Role fetched successfully')
  findById(@Param() params: GetRoleParamsDTO) {
    return this.roleService.findById(params.roleId)
  }

  @Post()
  @ApiOperation({ summary: 'Create a new role' })
  @ZodSerializerDto(GetRoleDetailResDTO)
  @ResponseMessage('Role created successfully')
  create(@Body() body: CreateRoleBodyDTO, @ActiveUser('userId') userId: number) {
    return this.roleService.create({ data: body, createdById: userId })
  }

  @Put(':roleId')
  @ApiOperation({ summary: 'Update a role and replace its permissions' })
  @ZodSerializerDto(GetRoleDetailResDTO)
  @ResponseMessage('Role updated successfully')
  update(@Body() body: UpdateRoleBodyDTO, @Param() params: GetRoleParamsDTO, @ActiveUser('userId') userId: number) {
    return this.roleService.update({ id: params.roleId, data: body, updatedById: userId })
  }

  @Delete(':roleId')
  @ApiOperation({ summary: 'Soft delete a role' })
  @ZodSerializerDto(MessageResDTO)
  @ResponseMessage('Role deleted successfully')
  delete(@Param() params: GetRoleParamsDTO, @ActiveUser('userId') userId: number) {
    return this.roleService.delete({ id: params.roleId, deletedById: userId })
  }
}
