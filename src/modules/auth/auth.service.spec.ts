import { UnauthorizedException, UnprocessableEntityException } from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { TypeOfVerificationCode, UserStatus } from 'src/shared/constants/auth.constant'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { EmailService } from 'src/shared/services/email.service'
import { HashingService } from 'src/shared/services/hashing.service'
import { TokenService } from 'src/shared/services/token.service'
import { TwoFactorService } from 'src/shared/services/two-factor.service'
import { AuthRepository } from './auth.repo'
import { AuthService } from './auth.service'

describe('AuthService', () => {
  let service: AuthService
  let sharedUserRepo: jest.Mocked<SharedUserRepository>
  let sharedRoleRepo: jest.Mocked<SharedRoleRepository>
  let authRepo: jest.Mocked<AuthRepository>
  let emailService: jest.Mocked<EmailService>
  let hashingService: jest.Mocked<HashingService>
  let tokenService: jest.Mocked<TokenService>
  let twoFactorService: jest.Mocked<TwoFactorService>

  const mockUser = {
    id: 1,
    email: 'client@example.com',
    name: 'Client User',
    password: 'hashed_password',
    phoneNumber: '0901234567',
    avatar: null,
    totpSecret: null,
    status: UserStatus.ACTIVE,
    roleId: 2,
    createdById: null,
    updatedById: null,
    deletedById: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: HashingService,
          useValue: {
            hash: jest.fn().mockResolvedValue('hashed_password'),
            compare: jest.fn().mockResolvedValue(true),
          },
        },
        {
          provide: EmailService,
          useValue: {
            sendOTP: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: SharedUserRepository,
          useValue: {
            findUnique: jest.fn(),
          },
        },
        {
          provide: AuthRepository,
          useValue: {
            createUser: jest.fn(),
            createVerificationCode: jest.fn(),
            findUniqueVerificationCode: jest.fn(),
            deleteVerificationCode: jest.fn(),
            createDevice: jest.fn(),
            createRefreshToken: jest.fn(),
            findUniqueUserIncludeRole: jest.fn(),
            findUniqueRefreshTokenIncludeUserRole: jest.fn(),
            updateDevice: jest.fn(),
            deleteRefreshToken: jest.fn(),
            updateUser: jest.fn(),
          },
        },
        {
          provide: SharedRoleRepository,
          useValue: {
            getClientRoleId: jest.fn().mockResolvedValue(2),
          },
        },
        {
          provide: TokenService,
          useValue: {
            signAccessToken: jest.fn().mockResolvedValue('mock_access_token'),
            signRefreshToken: jest.fn().mockResolvedValue('mock_refresh_token'),
            verifyRefreshToken: jest.fn(),
          },
        },
        {
          provide: TwoFactorService,
          useValue: {
            generateTOTPSecret: jest.fn(),
            verifyTOTP: jest.fn(),
          },
        },
      ],
    }).compile()

    service = module.get<AuthService>(AuthService)
    sharedUserRepo = module.get(SharedUserRepository)
    sharedRoleRepo = module.get(SharedRoleRepository)
    authRepo = module.get(AuthRepository)
    emailService = module.get(EmailService)
    hashingService = module.get(HashingService)
    tokenService = module.get(TokenService)
    twoFactorService = module.get(TwoFactorService)
  })

  describe('register', () => {
    const registerBody = {
      email: 'client@example.com',
      name: 'Client User',
      phoneNumber: '0901234567',
      password: 'Password123',
      confirmPassword: 'Password123',
      code: '123456',
    }

    it('should register a new user with hashed password, client role, and delete used OTP', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(null)
      authRepo.findUniqueVerificationCode.mockResolvedValue({
        id: 1,
        email: registerBody.email,
        code: '123456',
        type: TypeOfVerificationCode.REGISTER,
        expiresAt: new Date(Date.now() + 300000),
        createdAt: new Date(),
      })
      authRepo.createUser.mockResolvedValue(mockUser)
      authRepo.deleteVerificationCode.mockResolvedValue({
        id: 1,
        email: registerBody.email,
        code: '123456',
        type: TypeOfVerificationCode.REGISTER,
        expiresAt: new Date(),
        createdAt: new Date(),
      })

      const result = await service.register(registerBody)

      expect(result).toEqual(mockUser)
      expect(sharedRoleRepo.getClientRoleId.mock.calls.length).toBe(1)
      expect(hashingService.hash.mock.calls.length).toBe(1)
      expect(authRepo.createUser.mock.calls.length).toBe(1)
      expect(authRepo.deleteVerificationCode.mock.calls.length).toBe(1)
    })

    it('should throw UnprocessableEntityException if email already exists', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(mockUser)

      await expect(service.register(registerBody)).rejects.toThrow(UnprocessableEntityException)
    })

    it('should throw UnprocessableEntityException if OTP code is invalid', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(null)
      authRepo.findUniqueVerificationCode.mockResolvedValue({
        id: 1,
        email: registerBody.email,
        code: '999999',
        type: TypeOfVerificationCode.REGISTER,
        expiresAt: new Date(Date.now() + 300000),
        createdAt: new Date(),
      })

      await expect(service.register(registerBody)).rejects.toThrow(UnprocessableEntityException)
    })

    it('should throw UnprocessableEntityException if OTP code is expired', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(null)
      authRepo.findUniqueVerificationCode.mockResolvedValue({
        id: 1,
        email: registerBody.email,
        code: '123456',
        type: TypeOfVerificationCode.REGISTER,
        expiresAt: new Date(Date.now() - 1000),
        createdAt: new Date(),
      })

      await expect(service.register(registerBody)).rejects.toThrow(UnprocessableEntityException)
    })
  })

  describe('sendOTP', () => {
    it('should upsert verification code and send OTP email for new registration', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(null)
      authRepo.createVerificationCode.mockResolvedValue({
        id: 1,
        email: 'new@example.com',
        code: '123456',
        type: TypeOfVerificationCode.REGISTER,
        expiresAt: new Date(Date.now() + 300000),
        createdAt: new Date(),
      })

      const result = await service.sendOTP({
        email: 'new@example.com',
        type: TypeOfVerificationCode.REGISTER,
      })

      expect(result).toEqual({ message: 'OTP sent successfully' })
      expect(authRepo.createVerificationCode.mock.calls.length).toBe(1)
      expect(emailService.sendOTP.mock.calls.length).toBe(1)
    })

    it('should throw UnprocessableEntityException when registering with an existing email', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(mockUser)

      await expect(
        service.sendOTP({
          email: mockUser.email,
          type: TypeOfVerificationCode.REGISTER,
        }),
      ).rejects.toThrow(UnprocessableEntityException)
    })

    it('should throw UnprocessableEntityException for non-register OTP when email does not exist', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(null)

      await expect(
        service.sendOTP({
          email: 'missing@example.com',
          type: TypeOfVerificationCode.FORGOT_PASSWORD,
        }),
      ).rejects.toThrow(UnprocessableEntityException)
    })
  })

  describe('login', () => {
    const loginBody = {
      email: 'client@example.com',
      password: 'Password123',
      userAgent: 'Mozilla/5.0',
      ip: '127.0.0.1',
    }

    const mockUserWithRole = {
      ...mockUser,
      role: {
        id: 2,
        name: 'CLIENT',
        description: 'Client role',
        isActive: true,
        createdById: null,
        updatedById: null,
        deletedById: null,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    }

    it('should issue tokens and store refresh token on valid credentials', async () => {
      authRepo.findUniqueUserIncludeRole.mockResolvedValue(mockUserWithRole)
      hashingService.compare.mockResolvedValue(true)
      authRepo.createDevice.mockResolvedValue({
        id: 10,
        userId: mockUser.id,
        userAgent: 'Unknown',
        ip: '127.0.0.1',
        lastActive: new Date(),
        createdAt: new Date(),
        isActive: true,
      })
      authRepo.createRefreshToken.mockResolvedValue({
        token: 'mock_refresh_token',
        userId: mockUser.id,
        deviceId: 10,
        expiresAt: new Date(),
        createdAt: new Date(),
      })

      const result = await service.login(loginBody)

      expect(result).toEqual({
        accessToken: 'mock_access_token',
        refreshToken: 'mock_refresh_token',
      })
      expect(authRepo.createDevice.mock.calls[0][0]).toEqual({
        userId: mockUser.id,
        userAgent: loginBody.userAgent,
        ip: loginBody.ip,
      })
      expect(tokenService.signAccessToken.mock.calls[0][0]).toEqual({
        userId: mockUser.id,
        deviceId: 10,
        roleId: mockUser.roleId,
        roleName: 'CLIENT',
      })
      expect(tokenService.signRefreshToken.mock.calls[0][0]).toEqual({ userId: mockUser.id })
      expect(authRepo.createRefreshToken.mock.calls.length).toBe(1)
    })

    it('should throw UnprocessableEntityException if email does not exist', async () => {
      authRepo.findUniqueUserIncludeRole.mockResolvedValue(null)

      await expect(service.login(loginBody)).rejects.toThrow(UnprocessableEntityException)
    })

    it('should throw UnprocessableEntityException if password is invalid', async () => {
      authRepo.findUniqueUserIncludeRole.mockResolvedValue(mockUserWithRole)
      hashingService.compare.mockResolvedValue(false)

      await expect(service.login(loginBody)).rejects.toThrow(UnprocessableEntityException)
    })

    it('should throw UnauthorizedException if user status is not ACTIVE', async () => {
      authRepo.findUniqueUserIncludeRole.mockResolvedValue({
        ...mockUserWithRole,
        status: UserStatus.BLOCKED,
      })
      hashingService.compare.mockResolvedValue(true)

      await expect(service.login(loginBody)).rejects.toThrow(UnauthorizedException)
      expect(authRepo.createDevice.mock.calls.length).toBe(0)
    })
  })

  describe('refreshToken', () => {
    const refreshBody = {
      refreshToken: 'valid_refresh_token',
      userAgent: 'Mozilla/5.0',
      ip: '127.0.0.1',
    }

    const mockRefreshTokenRecord = {
      token: 'valid_refresh_token',
      userId: mockUser.id,
      deviceId: 10,
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
      user: {
        ...mockUser,
        role: {
          id: 2,
          name: 'CLIENT',
          description: 'Client role',
          isActive: true,
          createdById: null,
          updatedById: null,
          deletedById: null,
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      },
    }

    it('should rotate refresh token, update device, and return new token pair', async () => {
      tokenService.verifyRefreshToken.mockResolvedValue({
        userId: mockUser.id,
        uuid: 'uuid-1',
        iat: 1000,
        exp: 2000,
      })
      authRepo.findUniqueRefreshTokenIncludeUserRole.mockResolvedValue(mockRefreshTokenRecord)
      authRepo.updateDevice.mockResolvedValue({
        id: 10,
        userId: mockUser.id,
        userAgent: refreshBody.userAgent,
        ip: refreshBody.ip,
        lastActive: new Date(),
        createdAt: new Date(),
        isActive: true,
      })
      authRepo.deleteRefreshToken.mockResolvedValue({
        token: refreshBody.refreshToken,
        userId: mockUser.id,
        deviceId: 10,
        expiresAt: new Date(),
        createdAt: new Date(),
      })
      authRepo.createRefreshToken.mockResolvedValue({
        token: 'mock_refresh_token',
        userId: mockUser.id,
        deviceId: 10,
        expiresAt: new Date(),
        createdAt: new Date(),
      })

      const result = await service.refreshToken(refreshBody)

      expect(result).toEqual({
        accessToken: 'mock_access_token',
        refreshToken: 'mock_refresh_token',
      })
      expect(authRepo.updateDevice.mock.calls[0][0]).toBe(10)
      expect(authRepo.updateDevice.mock.calls[0][1]).toMatchObject({
        userAgent: refreshBody.userAgent,
        ip: refreshBody.ip,
      })
      expect(authRepo.deleteRefreshToken.mock.calls[0][0]).toEqual({ token: refreshBody.refreshToken })
      expect(tokenService.signAccessToken.mock.calls[0][0]).toEqual({
        userId: mockUser.id,
        deviceId: 10,
        roleId: mockUser.roleId,
        roleName: 'CLIENT',
      })
      expect(authRepo.createRefreshToken.mock.calls.length).toBe(1)
    })

    it('should throw UnauthorizedException when refresh token JWT is invalid', async () => {
      tokenService.verifyRefreshToken.mockRejectedValue(new Error('invalid token'))

      await expect(service.refreshToken(refreshBody)).rejects.toThrow(UnauthorizedException)
    })

    it('should throw UnauthorizedException when refresh token is revoked or missing in DB', async () => {
      tokenService.verifyRefreshToken.mockResolvedValue({
        userId: mockUser.id,
        uuid: 'uuid-1',
        iat: 1000,
        exp: 2000,
      })
      authRepo.findUniqueRefreshTokenIncludeUserRole.mockResolvedValue(null)

      await expect(service.refreshToken(refreshBody)).rejects.toThrow(UnauthorizedException)
    })
  })

  describe('logout', () => {
    it('should delete refresh token, deactivate device, and return success message', async () => {
      tokenService.verifyRefreshToken.mockResolvedValue({
        userId: mockUser.id,
        uuid: 'uuid-1',
        iat: 1000,
        exp: 2000,
      })
      authRepo.deleteRefreshToken.mockResolvedValue({
        token: 'valid_refresh_token',
        userId: mockUser.id,
        deviceId: 10,
        expiresAt: new Date(),
        createdAt: new Date(),
      })
      authRepo.updateDevice.mockResolvedValue({
        id: 10,
        userId: mockUser.id,
        userAgent: 'Mozilla/5.0',
        ip: '127.0.0.1',
        lastActive: new Date(),
        createdAt: new Date(),
        isActive: false,
      })

      const result = await service.logout('valid_refresh_token')

      expect(result).toEqual({ message: 'Logout successfully' })
      expect(authRepo.deleteRefreshToken.mock.calls[0][0]).toEqual({ token: 'valid_refresh_token' })
      expect(authRepo.updateDevice.mock.calls[0]).toEqual([10, { isActive: false }])
    })

    it('should throw UnauthorizedException when refresh token JWT is invalid', async () => {
      tokenService.verifyRefreshToken.mockRejectedValue(new Error('invalid token'))

      await expect(service.logout('invalid_token')).rejects.toThrow(UnauthorizedException)
    })

    it('should throw UnauthorizedException when refresh token is already revoked', async () => {
      tokenService.verifyRefreshToken.mockResolvedValue({
        userId: mockUser.id,
        uuid: 'uuid-1',
        iat: 1000,
        exp: 2000,
      })
      authRepo.deleteRefreshToken.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Record not found', {
          code: 'P2025',
          clientVersion: '6.0.0',
        }),
      )

      await expect(service.logout('revoked_token')).rejects.toThrow(UnauthorizedException)
    })
  })

  describe('forgotPassword', () => {
    const forgotPasswordBody = {
      email: 'client@example.com',
      code: '123456',
      newPassword: 'NewPassword@123',
      confirmNewPassword: 'NewPassword@123',
    }

    it('should reset password and delete used FORGOT_PASSWORD OTP', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(mockUser)
      authRepo.findUniqueVerificationCode.mockResolvedValue({
        id: 1,
        email: forgotPasswordBody.email,
        code: '123456',
        type: TypeOfVerificationCode.FORGOT_PASSWORD,
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: new Date(),
      })
      hashingService.hash.mockResolvedValue('new_hashed_password')
      authRepo.updateUser.mockResolvedValue({ ...mockUser, password: 'new_hashed_password' })
      authRepo.deleteVerificationCode.mockResolvedValue({
        id: 1,
        email: forgotPasswordBody.email,
        code: '123456',
        type: TypeOfVerificationCode.FORGOT_PASSWORD,
        expiresAt: new Date(),
        createdAt: new Date(),
      })

      const result = await service.forgotPassword(forgotPasswordBody)

      expect(result).toEqual({ message: 'Password reset successfully' })
      expect(hashingService.hash.mock.calls[0][0]).toBe(forgotPasswordBody.newPassword)
      expect(authRepo.updateUser.mock.calls[0]).toEqual([{ id: mockUser.id }, { password: 'new_hashed_password' }])
      expect(authRepo.deleteVerificationCode.mock.calls[0][0]).toEqual({
        email_type: {
          email: forgotPasswordBody.email,
          type: TypeOfVerificationCode.FORGOT_PASSWORD,
        },
      })
    })

    it('should throw UnprocessableEntityException when email does not exist', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(null)

      await expect(service.forgotPassword(forgotPasswordBody)).rejects.toThrow(UnprocessableEntityException)
    })

    it('should throw UnprocessableEntityException when OTP is invalid or expired', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(mockUser)
      authRepo.findUniqueVerificationCode.mockResolvedValue({
        id: 1,
        email: forgotPasswordBody.email,
        code: '999999',
        type: TypeOfVerificationCode.FORGOT_PASSWORD,
        expiresAt: new Date(Date.now() + 60_000),
        createdAt: new Date(),
      })

      await expect(service.forgotPassword(forgotPasswordBody)).rejects.toThrow(UnprocessableEntityException)
    })
  })

  describe('2FA (TOTP)', () => {
    describe('setupTwoFactorAuth', () => {
      it('should generate secret and URI, save totpSecret, and return them', async () => {
        sharedUserRepo.findUnique.mockResolvedValue({ ...mockUser, totpSecret: null })
        twoFactorService.generateTOTPSecret.mockReturnValue({
          secret: 'BASE32SECRET',
          uri: 'otpauth://totp/Ecommerce:client@example.com?secret=BASE32SECRET',
        })
        authRepo.updateUser.mockResolvedValue({ ...mockUser, totpSecret: 'BASE32SECRET' })

        const result = await service.setupTwoFactorAuth(mockUser.id)

        expect(result).toEqual({
          secret: 'BASE32SECRET',
          uri: 'otpauth://totp/Ecommerce:client@example.com?secret=BASE32SECRET',
        })
        expect(authRepo.updateUser.mock.calls[0]).toEqual([{ id: mockUser.id }, { totpSecret: 'BASE32SECRET' }])
      })

      it('should throw UnprocessableEntityException if 2FA is already enabled', async () => {
        sharedUserRepo.findUnique.mockResolvedValue({ ...mockUser, totpSecret: 'EXISTING_SECRET' })

        await expect(service.setupTwoFactorAuth(mockUser.id)).rejects.toThrow(UnprocessableEntityException)
      })
    })

    describe('disableTwoFactorAuth', () => {
      it('should disable 2FA with a valid totpCode', async () => {
        sharedUserRepo.findUnique.mockResolvedValue({ ...mockUser, totpSecret: 'BASE32SECRET' })
        twoFactorService.verifyTOTP.mockReturnValue(true)
        authRepo.updateUser.mockResolvedValue({ ...mockUser, totpSecret: null })

        const result = await service.disableTwoFactorAuth({ userId: mockUser.id, totpCode: '123456' })

        expect(result).toEqual({ message: '2FA disabled successfully' })
        expect(twoFactorService.verifyTOTP.mock.calls[0][0]).toEqual({
          email: mockUser.email,
          secret: 'BASE32SECRET',
          token: '123456',
        })
        expect(authRepo.updateUser.mock.calls[0]).toEqual([{ id: mockUser.id }, { totpSecret: null }])
      })

      it('should disable 2FA with a valid DISABLE_2FA email OTP code', async () => {
        sharedUserRepo.findUnique.mockResolvedValue({ ...mockUser, totpSecret: 'BASE32SECRET' })
        authRepo.findUniqueVerificationCode.mockResolvedValue({
          id: 1,
          email: mockUser.email,
          code: '654321',
          type: TypeOfVerificationCode.DISABLE_2FA,
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: new Date(),
        })
        authRepo.deleteVerificationCode.mockResolvedValue({
          id: 1,
          email: mockUser.email,
          code: '654321',
          type: TypeOfVerificationCode.DISABLE_2FA,
          expiresAt: new Date(),
          createdAt: new Date(),
        })
        authRepo.updateUser.mockResolvedValue({ ...mockUser, totpSecret: null })

        const result = await service.disableTwoFactorAuth({ userId: mockUser.id, code: '654321' })

        expect(result).toEqual({ message: '2FA disabled successfully' })
        expect(authRepo.deleteVerificationCode.mock.calls[0][0]).toEqual({
          email_type: { email: mockUser.email, type: TypeOfVerificationCode.DISABLE_2FA },
        })
        expect(authRepo.updateUser.mock.calls[0]).toEqual([{ id: mockUser.id }, { totpSecret: null }])
      })

      it('should throw UnprocessableEntityException if 2FA is not enabled', async () => {
        sharedUserRepo.findUnique.mockResolvedValue({ ...mockUser, totpSecret: null })

        await expect(service.disableTwoFactorAuth({ userId: mockUser.id, totpCode: '123456' })).rejects.toThrow(
          UnprocessableEntityException,
        )
      })
    })

    describe('login with 2FA enabled', () => {
      const mock2FAUserWithRole = {
        ...mockUser,
        totpSecret: 'BASE32SECRET',
        role: {
          id: 2,
          name: 'CLIENT',
          description: 'Client role',
          isActive: true,
          createdById: null,
          updatedById: null,
          deletedById: null,
          deletedAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      }

      const baseLoginBody = {
        email: 'client@example.com',
        password: 'Password123',
        userAgent: 'Mozilla/5.0',
        ip: '127.0.0.1',
      }

      it('should throw UnprocessableEntityException when neither totpCode nor code is provided', async () => {
        authRepo.findUniqueUserIncludeRole.mockResolvedValue(mock2FAUserWithRole)
        hashingService.compare.mockResolvedValue(true)

        await expect(service.login(baseLoginBody)).rejects.toThrow(UnprocessableEntityException)
      })

      it('should throw UnprocessableEntityException when totpCode is invalid', async () => {
        authRepo.findUniqueUserIncludeRole.mockResolvedValue(mock2FAUserWithRole)
        hashingService.compare.mockResolvedValue(true)
        twoFactorService.verifyTOTP.mockReturnValue(false)

        await expect(service.login({ ...baseLoginBody, totpCode: '000000' })).rejects.toThrow(
          UnprocessableEntityException,
        )
      })

      it('should issue tokens when totpCode is valid', async () => {
        authRepo.findUniqueUserIncludeRole.mockResolvedValue(mock2FAUserWithRole)
        hashingService.compare.mockResolvedValue(true)
        twoFactorService.verifyTOTP.mockReturnValue(true)
        authRepo.createDevice.mockResolvedValue({
          id: 10,
          userId: mockUser.id,
          userAgent: baseLoginBody.userAgent,
          ip: baseLoginBody.ip,
          lastActive: new Date(),
          createdAt: new Date(),
          isActive: true,
        })
        authRepo.createRefreshToken.mockResolvedValue({
          token: 'mock_refresh_token',
          userId: mockUser.id,
          deviceId: 10,
          expiresAt: new Date(),
          createdAt: new Date(),
        })

        const result = await service.login({ ...baseLoginBody, totpCode: '123456' })

        expect(result).toEqual({
          accessToken: 'mock_access_token',
          refreshToken: 'mock_refresh_token',
        })
      })

      it('should issue tokens and delete OTP when LOGIN email OTP code is valid', async () => {
        authRepo.findUniqueUserIncludeRole.mockResolvedValue(mock2FAUserWithRole)
        hashingService.compare.mockResolvedValue(true)
        authRepo.findUniqueVerificationCode.mockResolvedValue({
          id: 1,
          email: mockUser.email,
          code: '654321',
          type: TypeOfVerificationCode.LOGIN,
          expiresAt: new Date(Date.now() + 60_000),
          createdAt: new Date(),
        })
        authRepo.deleteVerificationCode.mockResolvedValue({
          id: 1,
          email: mockUser.email,
          code: '654321',
          type: TypeOfVerificationCode.LOGIN,
          expiresAt: new Date(),
          createdAt: new Date(),
        })
        authRepo.createDevice.mockResolvedValue({
          id: 10,
          userId: mockUser.id,
          userAgent: baseLoginBody.userAgent,
          ip: baseLoginBody.ip,
          lastActive: new Date(),
          createdAt: new Date(),
          isActive: true,
        })
        authRepo.createRefreshToken.mockResolvedValue({
          token: 'mock_refresh_token',
          userId: mockUser.id,
          deviceId: 10,
          expiresAt: new Date(),
          createdAt: new Date(),
        })

        const result = await service.login({ ...baseLoginBody, code: '654321' })

        expect(authRepo.deleteVerificationCode.mock.calls[0][0]).toEqual({
          email_type: { email: mockUser.email, type: TypeOfVerificationCode.LOGIN },
        })
        expect(result).toEqual({
          accessToken: 'mock_access_token',
          refreshToken: 'mock_refresh_token',
        })
      })
    })
  })
})
