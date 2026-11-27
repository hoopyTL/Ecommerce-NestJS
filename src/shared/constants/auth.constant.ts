export const TypeOfVerificationCode = {
  REGISTER: 'REGISTER',
  FORGOT_PASSWORD: 'FORGOT_PASSWORD',
  LOGIN: 'LOGIN',
  DISABLE_2FA: 'DISABLE_2FA',
} as const

export type TypeOfVerificationCodeType = (typeof TypeOfVerificationCode)[keyof typeof TypeOfVerificationCode]

export const UserStatus = {
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  BLOCKED: 'BLOCKED',
} as const

export type UserStatusType = (typeof UserStatus)[keyof typeof UserStatus]

export const REQUEST_USER_KEY = 'user'
export const IS_PUBLIC_KEY = 'isPublic'
export const SKIP_PERMISSION_KEY = 'skipPermission'
