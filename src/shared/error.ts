import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common'

export const NotFoundRecordException = new NotFoundException('Error.NotFoundRecord')
export const ForbiddenAccessException = new ForbiddenException('Error.Forbidden')
export const UserNotActiveException = new UnauthorizedException('Error.UserNotActive')
export const InvalidPasswordException = new UnprocessableEntityException([
  {
    message: 'Error.InvalidPassword',
    path: 'password',
  },
])
