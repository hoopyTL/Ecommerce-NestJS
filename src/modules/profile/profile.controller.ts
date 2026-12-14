import { Body, Controller, Get, Put } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { ZodSerializerDto } from 'nestjs-zod'
import { ActiveUser } from 'src/common/decorators/active-user.decorator'
import { ResponseMessage } from 'src/common/decorators/response-message.decorator'
import { SkipPermission } from 'src/common/decorators/skip-permission.decorator'
import { MessageResDTO } from 'src/shared/dtos/res.dto'
import { GetUserProfileResDTO, UpdateProfileResDTO } from 'src/shared/dtos/shared-user.dto'
import { ChangePasswordBodyDTO, UpdateMeBodyDTO } from './profile.dto'
import { ProfileService } from './profile.service'

@ApiTags('Profile')
@ApiBearerAuth()
@SkipPermission()
@Controller('profile')
export class ProfileController {
  constructor(private readonly profileService: ProfileService) {}

  @Get()
  @ApiOperation({ summary: 'Get current user profile with role and permissions' })
  @ZodSerializerDto(GetUserProfileResDTO)
  @ResponseMessage('Profile fetched successfully')
  getProfile(@ActiveUser('userId') userId: number) {
    return this.profileService.getProfile(userId)
  }

  @Put()
  @ApiOperation({ summary: 'Update current user profile' })
  @ZodSerializerDto(UpdateProfileResDTO)
  @ResponseMessage('Profile updated successfully')
  updateProfile(@Body() body: UpdateMeBodyDTO, @ActiveUser('userId') userId: number) {
    return this.profileService.updateProfile({ userId, body })
  }

  @Put('change-password')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Change current user password' })
  @ZodSerializerDto(MessageResDTO)
  @ResponseMessage('Password changed successfully')
  changePassword(@Body() body: ChangePasswordBodyDTO, @ActiveUser('userId') userId: number) {
    return this.profileService.changePassword({ userId, body })
  }
}
