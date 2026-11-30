import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { PaginationQueryDTO } from 'src/shared/dtos/request.dto'
import { MessageResDTO } from 'src/shared/dtos/res.dto'
import { GetUserProfileResDTO, UpdateProfileResDTO } from 'src/shared/dtos/shared-user.dto'
import { CreateUserBodyDTO, CreateUserResDTO, GetUserParamsDTO, GetUsersResDTO, UpdateUserBodyDTO } from './user.dto'
import { UserService } from './user.service'

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of users' })
  @ZodSerializerDto(GetUsersResDTO)
  @ResponseMessage('Users fetched successfully')
  list(@Query() query: PaginationQueryDTO) {
    return this.userService.list({
      page: query.page,
      limit: query.limit,
    })
  }

  @Get(':userId')
  @ApiOperation({ summary: 'Get user detail by id with role and permissions' })
  @ZodSerializerDto(GetUserProfileResDTO)
  @ResponseMessage('User fetched successfully')
  findById(@Param() params: GetUserParamsDTO) {
    return this.userService.findById(params.userId)
  }

  @Post()
  @ApiOperation({ summary: 'Create a new user' })
  @ZodSerializerDto(CreateUserResDTO)
  @ResponseMessage('User created successfully')
  create(@Body() body: CreateUserBodyDTO, @ActiveUser('userId') userId: number) {
    return this.userService.create({
      data: body,
      createdById: userId,
    })
  }

  @Put(':userId')
  @ApiOperation({ summary: 'Update a user by id' })
  @ZodSerializerDto(UpdateProfileResDTO)
  @ResponseMessage('User updated successfully')
  update(@Body() body: UpdateUserBodyDTO, @Param() params: GetUserParamsDTO, @ActiveUser('userId') userId: number) {
    return this.userService.update({
      data: body,
      id: params.userId,
      updatedById: userId,
    })
  }

  @Delete(':userId')
  @ApiOperation({ summary: 'Soft delete a user by id' })
  @ZodSerializerDto(MessageResDTO)
  @ResponseMessage('User deleted successfully')
  delete(@Param() params: GetUserParamsDTO, @ActiveUser('userId') userId: number) {
    return this.userService.delete({
      id: params.userId,
      deletedById: userId,
    })
  }
}
