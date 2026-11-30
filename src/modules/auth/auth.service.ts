import { Injectable } from '@nestjs/common'
import { RefreshToken } from '@prisma/client'
import * as ms from 'ms'
import { envConfig } from 'src/shared/config/env.config'
import { TypeOfVerificationCode, TypeOfVerificationCodeType, UserStatus } from 'src/shared/constants/auth.constant'
import { generateOTP, isNotFoundPrismaError } from 'src/shared/helpers'
import { MessageResType } from 'src/shared/models/res.model'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { EmailService } from 'src/shared/services/email.service'
import { HashingService } from 'src/shared/services/hashing.service'
import { TokenService } from 'src/shared/services/token.service'
import { TwoFactorService } from 'src/shared/services/two-factor.service'
import { AccessTokenPayloadCreate } from 'src/shared/types/jwt.type'
import {
  EmailAlreadyExistsException,
  EmailNotFoundException,
  InvalidOTPException,
  InvalidPasswordException,
  InvalidRefreshTokenException,
  InvalidTOTPAndCodeException,
  InvalidTOTPException,
  OTPExpiredException,
  RefreshTokenRevokedException,
  TOTPAlreadyEnabledException,
  TOTPNotEnabledException,
  UserNotActiveException,
} from './auth.error'
import {
  DisableTwoFactorBodyType,
  ForgotPasswordBodyType,
  LoginBodyType,
  LoginResType,
  RefreshTokenBodyType,
  RefreshTokenResType,
  RegisterBodyType,
  RegisterResType,
  SendOTPBodyType,
  TwoFactorSetupResType,
} from './auth.model'
import { AuthRepository } from './auth.repo'

@Injectable()
export class AuthService {
  constructor(
    private readonly hashingService: HashingService,
    private readonly emailService: EmailService,
    private readonly sharedUserRepository: SharedUserRepository,
    private readonly sharedRoleRepository: SharedRoleRepository,
    private readonly authRepository: AuthRepository,
    private readonly tokenService: TokenService,
    private readonly twoFactorService: TwoFactorService,
  ) {}

  async register(body: RegisterBodyType): Promise<RegisterResType> {
    // 1. Kiểm tra email đã tồn tại chưa
    const existingUser = await this.sharedUserRepository.findUnique({ email: body.email })
    if (existingUser) {
      throw EmailAlreadyExistsException
    }

    // 2. Xác thực mã OTP (tồn tại, khớp mã và còn hạn)
    await this.validateVerificationCode({
      email: body.email,
      code: body.code,
      type: TypeOfVerificationCode.REGISTER,
    })

    // 3. Lấy roleId của client và hash password song song
    const [clientRoleId, hashedPassword] = await Promise.all([
      this.sharedRoleRepository.getClientRoleId(),
      this.hashingService.hash(body.password),
    ])

    // 4. Lưu user mới (ACTIVE) và xóa mã OTP đã sử dụng song song
    const [createdUser] = await Promise.all([
      this.authRepository.createUser({
        email: body.email,
        name: body.name,
        phoneNumber: body.phoneNumber,
        password: hashedPassword,
        roleId: clientRoleId,
      }),
      this.authRepository.deleteVerificationCode({
        email_type: {
          email: body.email,
          type: TypeOfVerificationCode.REGISTER,
        },
      }),
    ])

    return createdUser
  }

  private async validateVerificationCode(payload: {
    email: string
    code: string
    type: TypeOfVerificationCodeType
  }): Promise<void> {
    const verificationCode = await this.authRepository.findUniqueVerificationCode({
      email_type: {
        email: payload.email,
        type: payload.type,
      },
    })

    if (!verificationCode || verificationCode.code !== payload.code) {
      throw InvalidOTPException
    }

    if (verificationCode.expiresAt < new Date()) {
      throw OTPExpiredException
    }
  }

  async sendOTP(body: SendOTPBodyType): Promise<{ message: string }> {
    // 1. Kiểm tra email đã tồn tại chưa dựa vào mục đích gửi OTP (REGISTER, FORGOT_PASSWORD, LOGIN, DISABLE_2FA)
    const existingUser = await this.sharedUserRepository.findUnique({ email: body.email })

    if (body.type === TypeOfVerificationCode.REGISTER && existingUser) {
      throw EmailAlreadyExistsException
    }

    if (body.type !== TypeOfVerificationCode.REGISTER && !existingUser) {
      throw EmailNotFoundException
    }

    // 2. Sinh OTP 6 số và tính thời gian hết hạn
    const code = generateOTP()
    const expiresAt = new Date(Date.now() + ms(envConfig.OTP_EXPIRES_IN as ms.StringValue))

    // 3. Lưu hoặc ghi đè mã OTP vào DB bằng upsert theo khóa (email, type).
    await this.authRepository.createVerificationCode({
      email: body.email,
      code,
      type: body.type,
      expiresAt,
    })

    // 4. Gửi email chứa OTP (hoặc log ra console trong local dev khi RESEND_API_KEY trống)
    await this.emailService.sendOTP({
      email: body.email,
      code,
    })

    // 5. Trả về thông báo.
    return { message: 'OTP sent successfully' }
  }

  async login(body: LoginBodyType & { userAgent: string; ip: string }): Promise<LoginResType> {
    // 1. Tìm user kèm role dựa trên email
    const user = await this.authRepository.findUniqueUserIncludeRole({ email: body.email })
    if (!user) {
      throw EmailNotFoundException
    }

    // 2. Kiểm tra mật khẩu
    const isPasswordValid = await this.hashingService.compare(body.password, user.password)
    if (!isPasswordValid) {
      throw InvalidPasswordException
    }

    // 3. Chặn tài khoản chưa kích hoạt hoặc đã bị khóa
    if (user.status !== UserStatus.ACTIVE) {
      throw UserNotActiveException
    }

    // 4. Nếu user đã bật 2FA thì bắt buộc xác thực TOTP hoặc OTP email (LOGIN)
    if (user.totpSecret) {
      await this.verifyTwoFactorOrOTP({
        email: user.email,
        totpSecret: user.totpSecret,
        totpCode: body.totpCode,
        code: body.code,
        otpType: TypeOfVerificationCode.LOGIN,
      })
    }

    // 5. Tạo Device
    const device = await this.authRepository.createDevice({
      userId: user.id,
      userAgent: body.userAgent,
      ip: body.ip,
    })

    // 6. Sinh cặp tokens & lưu Refresh Token vào DB
    return this.generateTokens({
      userId: user.id,
      deviceId: device.id,
      roleId: user.roleId,
      roleName: user.role.name,
    })
  }

  async generateTokens(payload: AccessTokenPayloadCreate): Promise<LoginResType> {
    const [accessToken, refreshToken] = await Promise.all([
      this.tokenService.signAccessToken(payload),
      this.tokenService.signRefreshToken({ userId: payload.userId }),
    ])

    await this.authRepository.createRefreshToken({
      userId: payload.userId,
      deviceId: payload.deviceId,
      token: refreshToken,
      expiresAt: new Date(Date.now() + ms(envConfig.REFRESH_TOKEN_EXPIRES_IN as ms.StringValue)),
    })

    return { accessToken, refreshToken }
  }

  async refreshToken({
    refreshToken,
    userAgent,
    ip,
  }: RefreshTokenBodyType & { userAgent: string; ip: string }): Promise<RefreshTokenResType> {
    // 1. Verify chữ ký & thời hạn của refreshToken
    let userId: number
    try {
      const decoded = await this.tokenService.verifyRefreshToken(refreshToken)
      userId = decoded.userId
    } catch {
      throw InvalidRefreshTokenException
    }

    // 2. Kiểm tra refreshToken còn tồn tại trong DB kèm thông tin user + role
    const refreshTokenInDb = await this.authRepository.findUniqueRefreshTokenIncludeUserRole({
      token: refreshToken,
    })
    if (!refreshTokenInDb) {
      throw RefreshTokenRevokedException
    }

    const {
      deviceId,
      user: { roleId, role, status, deletedAt },
    } = refreshTokenInDb

    if (deletedAt || status !== UserStatus.ACTIVE) {
      throw UserNotActiveException
    }

    // 3. Cập nhật thông tin Device và xóa refreshToken cũ (Rotation)
    await Promise.all([
      this.authRepository.updateDevice(deviceId, {
        userAgent,
        ip,
        lastActive: new Date(),
      }),
      this.authRepository.deleteRefreshToken({ token: refreshToken }),
    ])

    // 4. Sinh cặp tokens mới & lưu Refresh Token mới vào DB
    return this.generateTokens({
      userId,
      deviceId,
      roleId,
      roleName: role.name,
    })
  }

  async logout(refreshToken: string): Promise<MessageResType> {
    // 1. Verify chữ ký & thời hạn của refreshToken
    try {
      await this.tokenService.verifyRefreshToken(refreshToken)
    } catch {
      throw InvalidRefreshTokenException
    }

    // 2. Xóa refreshToken khỏi DB (lấy deviceId từ bản ghi vừa xóa)
    let deletedRefreshToken: RefreshToken
    try {
      deletedRefreshToken = await this.authRepository.deleteRefreshToken({
        token: refreshToken,
      })
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw RefreshTokenRevokedException
      }
      throw error
    }

    // 3. Cập nhật Device là không còn hoạt động
    await this.authRepository.updateDevice(deletedRefreshToken.deviceId, {
      isActive: false,
    })

    // 4. Trả về thông báo
    return { message: 'Logout successfully' }
  }

  async forgotPassword(body: ForgotPasswordBodyType): Promise<MessageResType> {
    // 1. Kiểm tra email có tồn tại trong hệ thống không
    const user = await this.sharedUserRepository.findUnique({ email: body.email })
    if (!user) {
      throw EmailNotFoundException
    }

    // 2. Xác thực mã OTP với mục đích FORGOT_PASSWORD
    await this.validateVerificationCode({
      email: body.email,
      code: body.code,
      type: TypeOfVerificationCode.FORGOT_PASSWORD,
    })

    // 3. Hash mật khẩu mới rồi cập nhật User và xóa OTP đã sử dụng song song
    const hashedPassword = await this.hashingService.hash(body.newPassword)
    await Promise.all([
      this.authRepository.updateUser({ id: user.id }, { password: hashedPassword }),
      this.authRepository.deleteVerificationCode({
        email_type: {
          email: body.email,
          type: TypeOfVerificationCode.FORGOT_PASSWORD,
        },
      }),
    ])

    // 4. Trả về thông báo
    return { message: 'Password reset successfully' }
  }

  private async verifyTwoFactorOrOTP(params: {
    email: string
    totpSecret: string
    totpCode?: string
    code?: string
    otpType: TypeOfVerificationCodeType
  }): Promise<void> {
    const { email, totpSecret, totpCode, code, otpType } = params

    if (totpCode) {
      const isValid = this.twoFactorService.verifyTOTP({
        email,
        secret: totpSecret,
        token: totpCode,
      })
      if (!isValid) {
        throw InvalidTOTPException
      }
      return
    }

    if (code) {
      await this.validateVerificationCode({ email, code, type: otpType })
      await this.authRepository.deleteVerificationCode({
        email_type: { email, type: otpType },
      })
      return
    }

    throw InvalidTOTPAndCodeException
  }

  async setupTwoFactorAuth(userId: number): Promise<TwoFactorSetupResType> {
    // 1. Lấy thông tin user và kiểm tra đã bật 2FA chưa
    const user = await this.sharedUserRepository.findUnique({ id: userId })
    if (!user) {
      throw EmailNotFoundException
    }
    if (user.totpSecret) {
      throw TOTPAlreadyEnabledException
    }

    // 2. Sinh secret & URI cho Google Authenticator rồi lưu vào DB
    const { secret, uri } = this.twoFactorService.generateTOTPSecret(user.email)
    await this.authRepository.updateUser({ id: user.id }, { totpSecret: secret })

    return { secret, uri }
  }

  async disableTwoFactorAuth(body: DisableTwoFactorBodyType & { userId: number }): Promise<MessageResType> {
    // 1. Lấy thông tin user và kiểm tra 2FA có đang bật không
    const user = await this.sharedUserRepository.findUnique({ id: body.userId })
    if (!user) {
      throw EmailNotFoundException
    }
    if (!user.totpSecret) {
      throw TOTPNotEnabledException
    }

    // 2. Xác thực bằng mã TOTP hoặc OTP email (DISABLE_2FA)
    await this.verifyTwoFactorOrOTP({
      email: user.email,
      totpSecret: user.totpSecret,
      totpCode: body.totpCode,
      code: body.code,
      otpType: TypeOfVerificationCode.DISABLE_2FA,
    })

    // 3. Xóa totpSecret khỏi DB để tắt 2FA
    await this.authRepository.updateUser({ id: user.id }, { totpSecret: null })

    return { message: '2FA disabled successfully' }
  }
}
