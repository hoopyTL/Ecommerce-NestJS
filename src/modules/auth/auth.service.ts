import { Injectable, UnprocessableEntityException } from '@nestjs/common'
import * as ms from 'ms'
import { envConfig } from 'src/shared/config/env.config'
import { TypeOfVerificationCode, TypeOfVerificationCodeType } from 'src/shared/constants/auth.constant'
import { generateOTP } from 'src/shared/helpers'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { EmailService } from 'src/shared/services/email.service'
import { HashingService } from 'src/shared/services/hashing.service'
import { TokenService } from 'src/shared/services/token.service'
import { LoginBodyType, LoginResType, RegisterBodyType, RegisterResType, SendOTPBodyType } from './auth.model'
import { AuthRepository } from './auth.repo'
import { RolesService } from './roles.service'

@Injectable()
export class AuthService {
  constructor(
    private readonly hashingService: HashingService,
    private readonly emailService: EmailService,
    private readonly sharedUserRepository: SharedUserRepository,
    private readonly authRepository: AuthRepository,
    private readonly rolesService: RolesService,
    private readonly tokenService: TokenService,
  ) {}

  async register(body: RegisterBodyType): Promise<RegisterResType> {
    // 1. Kiểm tra email đã tồn tại chưa
    const existingUser = await this.sharedUserRepository.findUnique({ email: body.email })
    if (existingUser) {
      throw new UnprocessableEntityException([{ message: 'Email already exists', path: 'email' }])
    }

    // 2. Xác thực mã OTP (tồn tại, khớp mã và còn hạn)
    await this.validateVerificationCode({
      email: body.email,
      code: body.code,
      type: TypeOfVerificationCode.REGISTER,
    })

    // 3. Lấy roleId của client và hash password song song
    const [clientRoleId, hashedPassword] = await Promise.all([
      this.rolesService.getClientRoleId(),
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
      throw new UnprocessableEntityException([{ message: 'Invalid OTP code', path: 'code' }])
    }

    if (verificationCode.expiresAt < new Date()) {
      throw new UnprocessableEntityException([{ message: 'OTP code has expired', path: 'code' }])
    }
  }

  async sendOTP(body: SendOTPBodyType): Promise<{ message: string }> {
    // 1. Kiểm tra email đã tồn tại chưa dựa vào mục đích gửi OTP (REGISTER, FORGOT_PASSWORD, LOGIN, DISABLE_2FA)
    const existingUser = await this.sharedUserRepository.findUnique({ email: body.email })

    if (body.type === TypeOfVerificationCode.REGISTER && existingUser) {
      throw new UnprocessableEntityException([{ message: 'Email already exists', path: 'email' }])
    }

    if (body.type !== TypeOfVerificationCode.REGISTER && !existingUser) {
      throw new UnprocessableEntityException([{ message: 'Email does not exist', path: 'email' }])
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
      throw new UnprocessableEntityException([{ message: 'Email does not exist', path: 'email' }])
    }

    // 2. Kiểm tra mật khẩu
    const isPasswordValid = await this.hashingService.compare(body.password, user.password)
    if (!isPasswordValid) {
      throw new UnprocessableEntityException([{ message: 'Invalid password', path: 'password' }])
    }

    // 3. Tạo Device và cặp JWT tokens
    const device = await this.authRepository.createDevice({
      userId: user.id,
      userAgent: body.userAgent,
      ip: body.ip,
    })

    const [accessToken, refreshToken] = await Promise.all([
      this.tokenService.signAccessToken({
        userId: user.id,
        deviceId: device.id,
        roleId: user.roleId,
        roleName: user.role.name,
      }),
      this.tokenService.signRefreshToken({ userId: user.id }),
    ])

    // 4. Lưu Refresh Token vào DB
    await this.authRepository.createRefreshToken({
      userId: user.id,
      deviceId: device.id,
      token: refreshToken,
      expiresAt: new Date(Date.now() + ms(envConfig.REFRESH_TOKEN_EXPIRES_IN as ms.StringValue)),
    })

    // 5. Trả về response
    return { accessToken, refreshToken }
  }
}
