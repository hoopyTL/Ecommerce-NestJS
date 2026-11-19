import { UnprocessableEntityException } from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'
import { UserStatus } from 'src/shared/constants/auth.constant'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { HashingService } from 'src/shared/services/hashing.service'
import { AuthRepository } from './auth.repo'
import { AuthService } from './auth.service'
import { RolesService } from './roles.service'

describe('AuthService', () => {
  let service: AuthService
  let sharedUserRepo: jest.Mocked<SharedUserRepository>
  let authRepo: jest.Mocked<AuthRepository>
  let hashingService: jest.Mocked<HashingService>
  let rolesService: jest.Mocked<RolesService>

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
          provide: SharedUserRepository,
          useValue: {
            findUnique: jest.fn(),
          },
        },
        {
          provide: AuthRepository,
          useValue: {
            createUser: jest.fn(),
          },
        },
        {
          provide: RolesService,
          useValue: {
            getClientRoleId: jest.fn().mockResolvedValue(2),
          },
        },
      ],
    }).compile()

    service = module.get<AuthService>(AuthService)
    sharedUserRepo = module.get(SharedUserRepository)
    authRepo = module.get(AuthRepository)
    hashingService = module.get(HashingService)
    rolesService = module.get(RolesService)
  })

  describe('register', () => {
    const registerBody = {
      email: 'client@example.com',
      name: 'Client User',
      phoneNumber: '0901234567',
      password: 'Password123',
      confirmPassword: 'Password123',
    }

    it('should register a new user with hashed password and client role', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(null)
      authRepo.createUser.mockResolvedValue(mockUser)

      const result = await service.register(registerBody)

      expect(result).toEqual(mockUser)
      expect(rolesService.getClientRoleId.mock.calls.length).toBe(1)
      expect(hashingService.hash.mock.calls.length).toBe(1)
      expect(authRepo.createUser.mock.calls.length).toBe(1)
    })

    it('should throw UnprocessableEntityException if email already exists', async () => {
      sharedUserRepo.findUnique.mockResolvedValue(mockUser)

      await expect(service.register(registerBody)).rejects.toThrow(UnprocessableEntityException)
    })
  })
})
