import { Test, TestingModule } from '@nestjs/testing'
import { HTTPMethod, Prisma, UserStatus } from '@prisma/client'
import { ForbiddenAccessException, NotFoundRecordException } from 'src/shared/error'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository, UserIncludeRolePermissionsType } from 'src/shared/repositories/shared-user.repo'
import { HashingService } from 'src/shared/services/hashing.service'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'
import { CannotUpdateOrDeleteYourselfException, RoleNotFoundException, UserAlreadyExistsException } from './user.error'
import { UserRepo } from './user.repo'
import { UserService } from './user.service'

describe('UserService', () => {
  let service: UserService
  let userRepo: jest.Mocked<UserRepo>
  let hashingService: jest.Mocked<HashingService>
  let sharedUserRepository: jest.Mocked<SharedUserRepository>
  let sharedRoleRepository: jest.Mocked<SharedRoleRepository>
  let rbacCacheService: { invalidateUser: jest.Mock }

  const now = new Date()
  const ADMIN_ROLE_ID = 1
  const CLIENT_ROLE_ID = 2
  const MANAGER_ROLE_ID = 3

  const mockAdminActor = {
    id: 1,
    email: 'admin@example.com',
    name: 'Admin User',
    password: 'hashed-admin-password',
    phoneNumber: '0900000001',
    avatar: null,
    totpSecret: null,
    status: UserStatus.ACTIVE,
    roleId: ADMIN_ROLE_ID,
    createdById: null,
    updatedById: null,
    deletedById: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  }

  const mockManagerActor = {
    ...mockAdminActor,
    id: 2,
    email: 'manager@example.com',
    name: 'Manager User',
    roleId: MANAGER_ROLE_ID,
  }

  const mockTargetClient: UserIncludeRolePermissionsType = {
    ...mockAdminActor,
    id: 10,
    email: 'client@example.com',
    name: 'Client User',
    roleId: CLIENT_ROLE_ID,
    role: {
      id: CLIENT_ROLE_ID,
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

  const mockTargetAdmin = {
    ...mockAdminActor,
    id: 99,
    email: 'other-admin@example.com',
    roleId: ADMIN_ROLE_ID,
  }

  const mockRole = {
    id: CLIENT_ROLE_ID,
    name: 'CLIENT',
    description: 'Client role',
    isActive: true,
    createdById: null,
    updatedById: null,
    deletedById: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  }

  const createPrismaKnownError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError('Prisma error', {
      code,
      clientVersion: '6.0.0',
    })

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserService,
        {
          provide: UserRepo,
          useValue: {
            list: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
            delete: jest.fn(),
          },
        },
        {
          provide: HashingService,
          useValue: {
            hash: jest.fn().mockResolvedValue('hashed-new-password'),
          },
        },
        {
          provide: SharedUserRepository,
          useValue: {
            findUnique: jest.fn(),
            findUniqueIncludeRolePermissions: jest.fn(),
          },
        },
        {
          provide: SharedRoleRepository,
          useValue: {
            getAdminRoleId: jest.fn().mockResolvedValue(ADMIN_ROLE_ID),
            findById: jest.fn().mockResolvedValue(mockRole),
          },
        },
        {
          provide: RbacCacheService,
          useValue: {
            invalidateUser: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile()

    service = module.get<UserService>(UserService)
    userRepo = module.get(UserRepo)
    hashingService = module.get(HashingService)
    sharedUserRepository = module.get(SharedUserRepository)
    sharedRoleRepository = module.get(SharedRoleRepository)
    rbacCacheService = module.get(RbacCacheService)
  })

  describe('list', () => {
    it('should delegate pagination query to userRepo.list', async () => {
      const paginatedResult = {
        data: [{ ...mockTargetClient, role: { id: CLIENT_ROLE_ID, name: 'CLIENT' } }],
        totalItems: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      }
      userRepo.list.mockResolvedValue(paginatedResult)

      const result = await service.list({ page: 1, limit: 10 })

      expect(result).toEqual(paginatedResult)
      expect(userRepo.list.mock.calls[0][0]).toEqual({ page: 1, limit: 10 })
    })
  })

  describe('findById', () => {
    it('should return user with role and permissions when found and role is active', async () => {
      sharedUserRepository.findUniqueIncludeRolePermissions.mockResolvedValue(mockTargetClient)

      const result = await service.findById(10)

      expect(result).toEqual(mockTargetClient)
    })

    it('should return empty permissions when role is inactive or soft-deleted', async () => {
      sharedUserRepository.findUniqueIncludeRolePermissions.mockResolvedValue({
        ...mockTargetClient,
        role: { ...mockTargetClient.role, isActive: false },
      })

      const result = await service.findById(10)

      expect(result.role.permissions).toEqual([])
    })

    it('should throw NotFoundRecordException when user does not exist', async () => {
      sharedUserRepository.findUniqueIncludeRolePermissions.mockResolvedValue(null)

      await expect(service.findById(999)).rejects.toThrow(NotFoundRecordException)
    })
  })

  describe('create', () => {
    const createBody = {
      email: 'newuser@example.com',
      name: 'New User',
      phoneNumber: '0901234567',
      avatar: 'google.com',
      password: 'Password123',
      roleId: CLIENT_ROLE_ID,
      status: UserStatus.ACTIVE,
    }

    it('should allow ADMIN to create a user with hashed password', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(mockAdminActor)
      userRepo.create.mockResolvedValue({ ...mockTargetClient, email: createBody.email })

      const result = await service.create({ data: createBody, createdById: mockAdminActor.id })

      expect(result.email).toBe(createBody.email)
      expect(hashingService.hash.mock.calls[0][0]).toBe('Password123')
      expect(userRepo.create.mock.calls[0][0]).toEqual({
        createdById: mockAdminActor.id,
        data: { ...createBody, password: 'hashed-new-password' },
      })
    })

    it('should allow ADMIN to create another ADMIN user', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(mockAdminActor)
      userRepo.create.mockResolvedValue(mockTargetAdmin)

      await service.create({
        data: { ...createBody, roleId: ADMIN_ROLE_ID },
        createdById: mockAdminActor.id,
      })

      expect(userRepo.create.mock.calls.length).toBe(1)
    })

    it('should forbid non-ADMIN from creating an ADMIN user', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(mockManagerActor)

      await expect(
        service.create({
          data: { ...createBody, roleId: ADMIN_ROLE_ID },
          createdById: mockManagerActor.id,
        }),
      ).rejects.toThrow(ForbiddenAccessException)
      expect(userRepo.create.mock.calls.length).toBe(0)
    })

    it('should throw RoleNotFoundException when roleId does not exist or is soft-deleted', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(mockAdminActor)
      sharedRoleRepository.findById.mockResolvedValue(null)

      await expect(service.create({ data: createBody, createdById: mockAdminActor.id })).rejects.toThrow(
        RoleNotFoundException,
      )
    })

    it('should throw UserAlreadyExistsException on P2002 unique email error', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(mockAdminActor)
      userRepo.create.mockRejectedValue(createPrismaKnownError('P2002'))

      await expect(service.create({ data: createBody, createdById: mockAdminActor.id })).rejects.toThrow(
        UserAlreadyExistsException,
      )
    })

    it('should throw RoleNotFoundException on P2003 foreign key error', async () => {
      sharedUserRepository.findUnique.mockResolvedValue(mockAdminActor)
      userRepo.create.mockRejectedValue(createPrismaKnownError('P2003'))

      await expect(service.create({ data: createBody, createdById: mockAdminActor.id })).rejects.toThrow(
        RoleNotFoundException,
      )
    })
  })

  describe('update', () => {
    const updateBody = {
      email: 'updated@example.com',
      name: 'Updated Name',
      phoneNumber: '0987654321',
      avatar: null,
      roleId: CLIENT_ROLE_ID,
      status: UserStatus.ACTIVE,
    }

    it('should update user without hashing password when password is omitted', async () => {
      sharedUserRepository.findUnique.mockResolvedValueOnce(mockTargetClient).mockResolvedValueOnce(mockAdminActor)
      userRepo.update.mockResolvedValue({ ...mockTargetClient, ...updateBody })

      await service.update({ id: mockTargetClient.id, data: updateBody, updatedById: mockAdminActor.id })

      expect(hashingService.hash.mock.calls.length).toBe(0)
      expect(userRepo.update.mock.calls[0][0]).toEqual({
        id: mockTargetClient.id,
        data: { ...updateBody, updatedById: mockAdminActor.id },
        revokeSessions: false,
      })
      expect(rbacCacheService.invalidateUser).toHaveBeenCalledWith(mockTargetClient.id)
    })

    it('should hash password and set revokeSessions=true when password is provided even if status remains ACTIVE', async () => {
      sharedUserRepository.findUnique.mockResolvedValueOnce(mockTargetClient).mockResolvedValueOnce(mockAdminActor)
      userRepo.update.mockResolvedValue({ ...mockTargetClient, status: UserStatus.ACTIVE })

      await service.update({
        id: mockTargetClient.id,
        data: { ...updateBody, password: 'ResetPassword123', status: UserStatus.ACTIVE },
        updatedById: mockAdminActor.id,
      })

      expect(hashingService.hash.mock.calls[0][0]).toBe('ResetPassword123')
      expect(userRepo.update.mock.calls[0][0]).toEqual({
        id: mockTargetClient.id,
        data: {
          ...updateBody,
          status: UserStatus.ACTIVE,
          password: 'hashed-new-password',
          updatedById: mockAdminActor.id,
        },
        revokeSessions: true,
      })
    })

    it('should set revokeSessions=true without hashing password when status is changed to BLOCKED', async () => {
      sharedUserRepository.findUnique.mockResolvedValueOnce(mockTargetClient).mockResolvedValueOnce(mockAdminActor)
      userRepo.update.mockResolvedValue({ ...mockTargetClient, status: UserStatus.BLOCKED })

      await service.update({
        id: mockTargetClient.id,
        data: { ...updateBody, status: UserStatus.BLOCKED },
        updatedById: mockAdminActor.id,
      })

      expect(hashingService.hash.mock.calls.length).toBe(0)
      expect(userRepo.update.mock.calls[0][0]).toEqual({
        id: mockTargetClient.id,
        data: {
          ...updateBody,
          status: UserStatus.BLOCKED,
          updatedById: mockAdminActor.id,
        },
        revokeSessions: true,
      })
    })

    it('should reject self-update with CannotUpdateOrDeleteYourselfException', async () => {
      await expect(
        service.update({ id: mockAdminActor.id, data: updateBody, updatedById: mockAdminActor.id }),
      ).rejects.toThrow(CannotUpdateOrDeleteYourselfException)
    })

    it('should throw NotFoundRecordException when target user does not exist', async () => {
      sharedUserRepository.findUnique.mockResolvedValueOnce(null)

      await expect(service.update({ id: 999, data: updateBody, updatedById: mockAdminActor.id })).rejects.toThrow(
        NotFoundRecordException,
      )
    })

    it('should forbid non-ADMIN from updating an existing ADMIN user', async () => {
      sharedUserRepository.findUnique.mockResolvedValueOnce(mockTargetAdmin).mockResolvedValueOnce(mockManagerActor)

      await expect(
        service.update({ id: mockTargetAdmin.id, data: updateBody, updatedById: mockManagerActor.id }),
      ).rejects.toThrow(ForbiddenAccessException)
    })

    it('should forbid non-ADMIN from promoting a CLIENT user to ADMIN', async () => {
      sharedUserRepository.findUnique
        .mockResolvedValueOnce(mockTargetClient)
        .mockResolvedValueOnce(mockManagerActor)
        .mockResolvedValueOnce(mockManagerActor)

      await expect(
        service.update({
          id: mockTargetClient.id,
          data: { ...updateBody, roleId: ADMIN_ROLE_ID },
          updatedById: mockManagerActor.id,
        }),
      ).rejects.toThrow(ForbiddenAccessException)
    })

    it('should throw UserAlreadyExistsException on P2002 duplicate email', async () => {
      sharedUserRepository.findUnique.mockResolvedValueOnce(mockTargetClient).mockResolvedValueOnce(mockAdminActor)
      userRepo.update.mockRejectedValue(createPrismaKnownError('P2002'))

      await expect(
        service.update({ id: mockTargetClient.id, data: updateBody, updatedById: mockAdminActor.id }),
      ).rejects.toThrow(UserAlreadyExistsException)
    })

    it('should throw NotFoundRecordException on P2025 during update', async () => {
      sharedUserRepository.findUnique.mockResolvedValueOnce(mockTargetClient).mockResolvedValueOnce(mockAdminActor)
      userRepo.update.mockRejectedValue(createPrismaKnownError('P2025'))

      await expect(
        service.update({ id: mockTargetClient.id, data: updateBody, updatedById: mockAdminActor.id }),
      ).rejects.toThrow(NotFoundRecordException)
      expect(rbacCacheService.invalidateUser).not.toHaveBeenCalled()
    })
  })

  describe('delete', () => {
    it('should soft-delete target user and return success message', async () => {
      sharedUserRepository.findUnique.mockResolvedValueOnce(mockTargetClient).mockResolvedValueOnce(mockAdminActor)
      userRepo.delete.mockResolvedValue({ ...mockTargetClient, deletedAt: now })

      const result = await service.delete({ id: mockTargetClient.id, deletedById: mockAdminActor.id })

      expect(result).toEqual({ message: 'User deleted successfully' })
      expect(userRepo.delete.mock.calls[0][0]).toEqual({
        id: mockTargetClient.id,
        deletedById: mockAdminActor.id,
      })
      expect(rbacCacheService.invalidateUser).toHaveBeenCalledWith(mockTargetClient.id)
    })

    it('should reject self-delete with CannotUpdateOrDeleteYourselfException', async () => {
      await expect(service.delete({ id: mockAdminActor.id, deletedById: mockAdminActor.id })).rejects.toThrow(
        CannotUpdateOrDeleteYourselfException,
      )
    })

    it('should throw NotFoundRecordException when target user does not exist', async () => {
      sharedUserRepository.findUnique.mockResolvedValueOnce(null)

      await expect(service.delete({ id: 999, deletedById: mockAdminActor.id })).rejects.toThrow(NotFoundRecordException)
    })

    it('should forbid non-ADMIN from deleting an ADMIN user', async () => {
      sharedUserRepository.findUnique.mockResolvedValueOnce(mockTargetAdmin).mockResolvedValueOnce(mockManagerActor)

      await expect(service.delete({ id: mockTargetAdmin.id, deletedById: mockManagerActor.id })).rejects.toThrow(
        ForbiddenAccessException,
      )
      expect(userRepo.delete.mock.calls.length).toBe(0)
      expect(rbacCacheService.invalidateUser).not.toHaveBeenCalled()
    })
  })
})
