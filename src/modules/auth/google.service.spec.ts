import { Test, TestingModule } from '@nestjs/testing'
import { google } from 'googleapis'
import { UserStatus } from 'src/shared/constants/auth.constant'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { HashingService } from 'src/shared/services/hashing.service'
import { AuthRepository } from './auth.repo'
import { AuthService } from './auth.service'
import { GoogleService } from './google.service'

const mockGenerateAuthUrl = jest.fn<string, [{ state: string }]>()
const mockGetToken = jest.fn()
const mockSetCredentials = jest.fn()
const mockUserinfoGet = jest.fn()

jest.mock('googleapis', () => ({
  google: {
    auth: {
      OAuth2: jest.fn().mockImplementation(() => ({
        generateAuthUrl: mockGenerateAuthUrl,
        getToken: mockGetToken,
        setCredentials: mockSetCredentials,
      })),
    },
    oauth2: jest.fn().mockImplementation(() => ({
      userinfo: {
        get: mockUserinfoGet,
      },
    })),
  },
}))

describe('GoogleService', () => {
  let service: GoogleService
  let authRepo: jest.Mocked<AuthRepository>
  let authService: jest.Mocked<AuthService>
  let sharedRoleRepo: jest.Mocked<SharedRoleRepository>
  let hashingService: jest.Mocked<HashingService>

  const mockRole = {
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
  }

  const mockUserWithRole = {
    id: 1,
    email: 'googleuser@gmail.com',
    name: 'Google User',
    password: 'hashed_password',
    phoneNumber: '',
    avatar: 'https://example.com/avatar.png',
    totpSecret: null,
    status: UserStatus.ACTIVE,
    roleId: 2,
    createdById: null,
    updatedById: null,
    deletedById: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    role: mockRole,
  }

  beforeEach(async () => {
    jest.clearAllMocks()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GoogleService,
        {
          provide: AuthRepository,
          useValue: {
            findUniqueUserIncludeRole: jest.fn(),
            createUserIncludeRole: jest.fn(),
            createDevice: jest.fn(),
          },
        },
        {
          provide: AuthService,
          useValue: {
            generateTokens: jest.fn().mockResolvedValue({
              accessToken: 'mock_access_token',
              refreshToken: 'mock_refresh_token',
            }),
          },
        },
        {
          provide: SharedRoleRepository,
          useValue: {
            getClientRoleId: jest.fn().mockResolvedValue(2),
          },
        },
        {
          provide: HashingService,
          useValue: {
            hash: jest.fn().mockResolvedValue('hashed_random_password'),
          },
        },
      ],
    }).compile()

    service = module.get<GoogleService>(GoogleService)
    authRepo = module.get(AuthRepository)
    authService = module.get(AuthService)
    sharedRoleRepo = module.get(SharedRoleRepository)
    hashingService = module.get(HashingService)
  })

  describe('getAuthorizationUrl', () => {
    it('should generate Google OAuth URL with base64-encoded state', () => {
      mockGenerateAuthUrl.mockReturnValue('https://accounts.google.com/o/oauth2/v2/auth?mock=1')

      const result = service.getAuthorizationUrl({ userAgent: 'Mozilla/5.0', ip: '127.0.0.1' })

      expect(result).toEqual({ url: 'https://accounts.google.com/o/oauth2/v2/auth?mock=1' })
      expect(mockGenerateAuthUrl).toHaveBeenCalledTimes(1)
      const args = mockGenerateAuthUrl.mock.calls[0][0]
      expect(JSON.parse(Buffer.from(args.state, 'base64').toString('utf-8'))).toEqual({
        userAgent: 'Mozilla/5.0',
        ip: '127.0.0.1',
      })
    })
  })

  describe('googleCallback', () => {
    const validState = Buffer.from(JSON.stringify({ userAgent: 'Chrome', ip: '10.0.0.1' })).toString('base64')

    it('should create a new user, device, and issue tokens when email does not exist', async () => {
      mockGetToken.mockResolvedValue({ tokens: { access_token: 'google_access_token' } })
      mockUserinfoGet.mockResolvedValue({
        data: {
          email: 'googleuser@gmail.com',
          name: 'Google User',
          picture: 'https://example.com/avatar.png',
        },
      })
      authRepo.findUniqueUserIncludeRole.mockResolvedValue(null)
      authRepo.createUserIncludeRole.mockResolvedValue(mockUserWithRole)
      authRepo.createDevice.mockResolvedValue({
        id: 15,
        userId: 1,
        userAgent: 'Chrome',
        ip: '10.0.0.1',
        lastActive: new Date(),
        createdAt: new Date(),
        isActive: true,
      })

      const result = await service.googleCallback({ code: 'auth_code', state: validState })

      expect(google.oauth2).toHaveBeenCalled()
      expect(sharedRoleRepo.getClientRoleId.mock.calls.length).toBe(1)
      expect(hashingService.hash.mock.calls.length).toBe(1)
      expect(authRepo.createUserIncludeRole.mock.calls[0][0]).toMatchObject({
        email: 'googleuser@gmail.com',
        name: 'Google User',
        phoneNumber: '',
        roleId: 2,
        avatar: 'https://example.com/avatar.png',
      })
      expect(authRepo.createDevice.mock.calls[0][0]).toEqual({
        userId: 1,
        userAgent: 'Chrome',
        ip: '10.0.0.1',
      })
      expect(authService.generateTokens.mock.calls[0][0]).toEqual({
        userId: 1,
        deviceId: 15,
        roleId: 2,
        roleName: 'CLIENT',
      })
      expect(result).toEqual({
        accessToken: 'mock_access_token',
        refreshToken: 'mock_refresh_token',
      })
    })

    it('should reuse existing active user without creating a new user', async () => {
      mockGetToken.mockResolvedValue({ tokens: { access_token: 'google_access_token' } })
      mockUserinfoGet.mockResolvedValue({
        data: {
          email: 'googleuser@gmail.com',
          name: 'Google User',
        },
      })
      authRepo.findUniqueUserIncludeRole.mockResolvedValue(mockUserWithRole)
      authRepo.createDevice.mockResolvedValue({
        id: 20,
        userId: 1,
        userAgent: 'Unknown',
        ip: '127.0.0.1',
        lastActive: new Date(),
        createdAt: new Date(),
        isActive: true,
      })

      const result = await service.googleCallback({ code: 'auth_code', state: 'invalid_base64' })

      expect(authRepo.createUserIncludeRole.mock.calls.length).toBe(0)
      expect(authRepo.createDevice.mock.calls[0][0]).toEqual({
        userId: 1,
        userAgent: 'Unknown',
        ip: '127.0.0.1',
      })
      expect(result).toEqual({
        accessToken: 'mock_access_token',
        refreshToken: 'mock_refresh_token',
      })
    })

    it('should throw error when user account is blocked', async () => {
      mockGetToken.mockResolvedValue({ tokens: { access_token: 'google_access_token' } })
      mockUserinfoGet.mockResolvedValue({
        data: { email: 'googleuser@gmail.com' },
      })
      authRepo.findUniqueUserIncludeRole.mockResolvedValue({
        ...mockUserWithRole,
        status: UserStatus.BLOCKED,
      })

      await expect(service.googleCallback({ code: 'auth_code', state: validState })).rejects.toThrow(
        'Error.UserNotActive',
      )
    })

    it('should throw error when Google profile has no email', async () => {
      mockGetToken.mockResolvedValue({ tokens: { access_token: 'google_access_token' } })
      mockUserinfoGet.mockResolvedValue({ data: { name: 'No Email' } })

      await expect(service.googleCallback({ code: 'auth_code', state: validState })).rejects.toThrow(
        'Error.GoogleEmailNotFound',
      )
    })
  })
})
