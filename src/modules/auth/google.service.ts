import { Injectable } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { OAuth2Client } from 'google-auth-library'
import { google } from 'googleapis'
import { envConfig } from 'src/shared/config/env.config'
import { UserStatus } from 'src/shared/constants/auth.constant'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { HashingService } from 'src/shared/services/hashing.service'
import { GoogleEmailNotFoundException, UserNotActiveException } from './auth.error'
import { GetAuthorizationUrlResType, GoogleAuthStateType, LoginResType } from './auth.model'
import { AuthRepository } from './auth.repo'
import { AuthService } from './auth.service'

@Injectable()
export class GoogleService {
  private readonly oauth2Client: OAuth2Client

  constructor(
    private readonly authRepository: AuthRepository,
    private readonly authService: AuthService,
    private readonly sharedRoleRepository: SharedRoleRepository,
    private readonly hashingService: HashingService,
  ) {
    this.oauth2Client = new google.auth.OAuth2(
      envConfig.GOOGLE_CLIENT_ID,
      envConfig.GOOGLE_CLIENT_SECRET,
      envConfig.GOOGLE_REDIRECT_URI,
    )
  }

  // Tạo URL chuyển hướng tới màn hình cấp quyền của Google
  getAuthorizationUrl({ userAgent, ip }: GoogleAuthStateType): GetAuthorizationUrlResType {
    // 1. Khai báo quyền (scope) muốn lấy từ tài khoản Google (email + thông tin cơ bản)
    const scopes = [
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile',
    ]

    // 2. Đóng gói userAgent & ip vào state (base64) để không bị mất qua vòng redirect sang Google
    const state = Buffer.from(JSON.stringify({ userAgent, ip })).toString('base64')

    // 3. Tạo URL chuyển hướng tới màn hình cấp quyền của Google
    const url = this.oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: scopes,
      include_granted_scopes: true,
      state,
    })

    return { url }
  }

  private parseState(state?: string): GoogleAuthStateType {
    const fallback: GoogleAuthStateType = { userAgent: 'Unknown', ip: '127.0.0.1' }
    if (!state) return fallback

    try {
      const decoded = JSON.parse(Buffer.from(state, 'base64').toString('utf-8')) as Partial<GoogleAuthStateType>
      return {
        userAgent: typeof decoded.userAgent === 'string' && decoded.userAgent ? decoded.userAgent : fallback.userAgent,
        ip: typeof decoded.ip === 'string' && decoded.ip ? decoded.ip : fallback.ip,
      }
    } catch {
      return fallback
    }
  }

  async googleCallback({ code, state }: { code: string; state?: string }): Promise<LoginResType> {
    // 1. Giải mã state để khôi phục userAgent & ip gốc của client
    const { userAgent, ip } = this.parseState(state)

    // 2. Dùng authorization code đổi lấy token của Google (gọi server-to-server)
    const { tokens } = await this.oauth2Client.getToken(code)
    this.oauth2Client.setCredentials(tokens)

    // 3. Dùng token vừa nhận để lấy thông tin hồ sơ Google (email, name, picture)
    const oauth2 = google.oauth2({ auth: this.oauth2Client, version: 'v2' })
    const { data } = await oauth2.userinfo.get()

    if (!data.email) {
      throw GoogleEmailNotFoundException
    }

    // 4. Tìm user theo email; nếu chưa tồn tại thì tự động tạo tài khoản CLIENT mới
    let user = await this.authRepository.findUniqueUserIncludeRole({ email: data.email })

    if (!user) {
      const [clientRoleId, hashedPassword] = await Promise.all([
        this.sharedRoleRepository.getClientRoleId(),
        // Sinh mật khẩu ngẫu nhiên đã hash để đáp ứng ràng buộc NOT NULL của DB (không ảnh hưởng luồng Google)
        this.hashingService.hash(randomUUID()),
      ])

      user = await this.authRepository.createUserIncludeRole({
        email: data.email,
        name: data.name ?? '',
        // Scope Google cơ bản không trả SĐT nên tạm để rỗng, user có thể bổ sung sau ở Profile
        phoneNumber: '',
        password: hashedPassword,
        roleId: clientRoleId,
        avatar: data.picture ?? null,
      })
    } else if (user.status !== UserStatus.ACTIVE) {
      throw UserNotActiveException
    }

    // 5. Ghi nhận thiết bị đăng nhập và phát hành cặp JWT riêng của hệ thống
    const device = await this.authRepository.createDevice({
      userId: user.id,
      userAgent,
      ip,
    })

    return this.authService.generateTokens({
      userId: user.id,
      deviceId: device.id,
      roleId: user.roleId,
      roleName: user.role.name,
    })
  }
}
