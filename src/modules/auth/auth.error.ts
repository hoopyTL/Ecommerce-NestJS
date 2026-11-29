import { UnauthorizedException, UnprocessableEntityException } from '@nestjs/common'
export { InvalidPasswordException, UserNotActiveException } from 'src/shared/error'

export const EmailAlreadyExistsException = new UnprocessableEntityException([
  {
    message: 'Error.EmailAlreadyExists',
    path: 'email',
  },
])

export const EmailNotFoundException = new UnprocessableEntityException([
  {
    message: 'Error.EmailNotFound',
    path: 'email',
  },
])

export const InvalidOTPException = new UnprocessableEntityException([
  {
    message: 'Error.InvalidOTP',
    path: 'code',
  },
])

export const OTPExpiredException = new UnprocessableEntityException([
  {
    message: 'Error.OTPExpired',
    path: 'code',
  },
])

export const InvalidTOTPException = new UnprocessableEntityException([
  {
    message: 'Error.InvalidTOTP',
    path: 'totpCode',
  },
])

export const InvalidTOTPAndCodeException = new UnprocessableEntityException([
  {
    message: 'Error.InvalidTOTPAndCode',
    path: 'totpCode',
  },
  {
    message: 'Error.InvalidTOTPAndCode',
    path: 'code',
  },
])

export const InvalidRefreshTokenException = new UnauthorizedException('Error.InvalidRefreshToken')

export const RefreshTokenRevokedException = new UnauthorizedException('Error.RefreshTokenRevoked')

export const GoogleEmailNotFoundException = new UnauthorizedException('Error.GoogleEmailNotFound')

export const TOTPAlreadyEnabledException = new UnprocessableEntityException('Error.TOTPAlreadyEnabled')

export const TOTPNotEnabledException = new UnprocessableEntityException('Error.TOTPNotEnabled')
