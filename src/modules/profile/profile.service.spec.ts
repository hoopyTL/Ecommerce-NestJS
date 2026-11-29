import { Test, TestingModule } from '@nestjs/testing'
import { HTTPMethod, Prisma, UserStatus } from '@prisma/client'
import { InvalidPasswordException, NotFoundRecordException, UserNotActiveException } from 'src/shared/error'
import { SharedUserRepository, UserIncludeRolePermissionsType } from 'src/shared/repositories/shared-user.repo'
import { HashingService } from 'src/shared/services/hashing.service'
import { ProfileService } from './profile.service'

describe('ProfileService', () => {
  let service: ProfileService
  let sharedUserRepository: jest.Mocked<SharedUserRepository>
  let hashingService: jest.Mocked<HashingService>

  const now = new Date()

  const mockUser: UserIncludeRolePermissionsType = {
    id: 10,
    email: 'user@example.com',
    name: 'Test User',
    password: 'hashed-password',
    phoneNumber: '0901234567',
    avatar: 'https://example.com/avatar.png',
    totpSecret: null,
    status: UserStatus.ACTIVE,
    roleId: 2,
    createdById: null,
    updatedById: null,
    deletedById: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
    role: {
      id: 2,
      name: 'CLIENT',
      isActive: true,
      deletedAt: null,
      permissions: [
        {
          id: 1,
          name: 'GET /api/v1/languages',
          module: 'LANGUAGES',
          path: '/api/v1/languages',
          method: HTTPMethod.GET,
        },
      ],
    },
  }

  const createPrismaKnownError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError('Prisma error', {
      code,
      clientVersion: '6.0.0',
    })

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProfileService,
        {
          provide: SharedUserRepository,
          useValue: {
            findUnique: jest.fn(),
            findUniqueIncludeRolePermissions: jest.fn(),
            update: jest.fn(),
          },
        },
        {
          provide: HashingService,
          useValue: {
            compare: jest.fn(),
            hash: jest.fn(),
          },
        },
      ],
    }).compile()

    service = module.get<ProfileService>(ProfileService)
    sharedUserRepository = module.get(SharedUserRepository)
    hashingService = module.get(HashingService)
  })

  describe('getProfile', () => {
    it('should return user profile with role and permissions when user and role are active', async () => {
      sharedUserRepository.findUniqueIncludeRolePermissions.mockResolvedValue(mockUser)

      const result = await service.getProfile(10)

      expect(result).toEqual(mockUser)
      expect(sharedUserRepository.findUniqueIncludeRolePermissions.mock.calls[0][0]).toEqual({
        id: 10,
      })
    })

    it('should return empty permissions when role is inactive', async () => {
      sharedUserRepository.findUniqueIncludeRolePermissions.mockResolvedValue({
        ...mockUser,
        role: {
          ...mockUser.role,
          isActive: false,
        },
      })

      const result = await service.getProfile(10)

      expect(result.role.permissions).toEqual([])
    })

    it('should return empty permissions when role is soft-deleted', async () => {
      sharedUserRepository.findUniqueIncludeRolePermissions.mockResolvedValue({
        ...mockUser,
        role: {
          ...mockUser.role,
          deletedAt: now,
        },
      })

      const result = await service.getProfile(10)

      expect(result.role.permissions).toEqual([])
    })

    it('should throw NotFoundRecordException when user does not exist', async () => {
      sharedUserRepository.findUniqueIncludeRolePermissions.mockResolvedValue(null)

      await expect(service.getProfile(999)).rejects.toThrow(NotFoundRecordException)
    })

    it('should throw UserNotActiveException when user is not active', async () => {
      sharedUserRepository.findUniqueIncludeRolePermissions.mockResolvedValue({
        ...mockUser,
        status: UserStatus.BLOCKED,
      })

      await expect(service.getProfile(10)).rejects.toThrow(UserNotActiveException)
    })
  })

  describe('updateProfile', () => {
    const updateBody = {
      name: 'Updated Name',
      phoneNumber: '0987654321',
      avatar: 'https://example.com/new-avatar.png',
    }

    it('should update profile fields and set updatedById', async () => {
      const updatedUser = {
        ...mockUser,
        ...updateBody,
        updatedById: 10,
      }
      sharedUserRepository.findUnique.mockResolvedValue(mockUser)
      sharedUserRepository.update.mockResolvedValue(updatedUser)

      const result = await service.updateProfile({ userId: 10, body: updateBody })

      expect(result).toEqual(updatedUser)
      expect(sharedUserRepository.update.mock.calls[0]).toEqual([{ id: 10 }, { ...updateBody, updatedById: 10 }])
    })

    it('should throw NotFoundRecordException when user does not exist', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(null)

      await expect(service.updateProfile({ userId: 999, body: updateBody })).rejects.toThrow(NotFoundRecordException)
    })

    it('should throw UserNotActiveException when user is inactive', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({
        ...mockUser,
        status: UserStatus.INACTIVE,
      })

      await expect(service.updateProfile({ userId: 10, body: updateBody })).rejects.toThrow(UserNotActiveException)
    })

    it('should throw NotFoundRecordException when Prisma throws P2025 on update', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(mockUser)
      sharedUserRepository.update.mockRejectedValue(createPrismaKnownError('P2025'))

      await expect(service.updateProfile({ userId: 10, body: updateBody })).rejects.toThrow(NotFoundRecordException)
    })

    it('should rethrow unexpected errors on update', async () => {
      const dbError = new Error('Unexpected DB failure')
      sharedUserRepository.findUnique.mockResolvedValue(mockUser)
      sharedUserRepository.update.mockRejectedValue(dbError)

      await expect(service.updateProfile({ userId: 10, body: updateBody })).rejects.toThrow(dbError)
    })
  })

  describe('changePassword', () => {
    const changePasswordBody = {
      password: 'oldPassword123',
      newPassword: 'newPassword123',
      confirmNewPassword: 'newPassword123',
    }

    it('should verify current password, hash new password, and update user', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(mockUser)
      hashingService.compare.mockResolvedValue(true)
      hashingService.hash.mockResolvedValue('new-hashed-password')
      sharedUserRepository.update.mockResolvedValue({
        ...mockUser,
        password: 'new-hashed-password',
        updatedById: 10,
      })

      const result = await service.changePassword({ userId: 10, body: changePasswordBody })

      expect(result).toEqual({ message: 'Password changed successfully' })
      expect(hashingService.compare.mock.calls[0]).toEqual(['oldPassword123', 'hashed-password'])
      expect(hashingService.hash.mock.calls[0]).toEqual(['newPassword123'])
      expect(sharedUserRepository.update.mock.calls[0]).toEqual([
        { id: 10 },
        { password: 'new-hashed-password', updatedById: 10 },
      ])
    })

    it('should throw InvalidPasswordException when current password does not match', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(mockUser)
      hashingService.compare.mockResolvedValue(false)

      await expect(service.changePassword({ userId: 10, body: changePasswordBody })).rejects.toThrow(
        InvalidPasswordException,
      )
      expect(sharedUserRepository.update.mock.calls.length).toBe(0)
    })

    it('should throw NotFoundRecordException when user does not exist', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(null)

      await expect(service.changePassword({ userId: 999, body: changePasswordBody })).rejects.toThrow(
        NotFoundRecordException,
      )
    })

    it('should throw UserNotActiveException when user is blocked', async () => {
      sharedUserRepository.findUnique.mockResolvedValue({
        ...mockUser,
        status: UserStatus.BLOCKED,
      })

      await expect(service.changePassword({ userId: 10, body: changePasswordBody })).rejects.toThrow(
        UserNotActiveException,
      )
    })

    it('should throw NotFoundRecordException when Prisma throws P2025 on update', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(mockUser)
      hashingService.compare.mockResolvedValue(true)
      hashingService.hash.mockResolvedValue('new-hashed-password')
      sharedUserRepository.update.mockRejectedValue(createPrismaKnownError('P2025'))

      await expect(service.changePassword({ userId: 10, body: changePasswordBody })).rejects.toThrow(
        NotFoundRecordException,
      )
    })
  })
})
