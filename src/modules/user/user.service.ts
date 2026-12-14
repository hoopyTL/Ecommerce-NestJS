import { Injectable, Optional } from '@nestjs/common'
import { User } from '@prisma/client'
import { UserStatus } from 'src/shared/constants/auth.constant'
import { ForbiddenAccessException, NotFoundRecordException } from 'src/shared/error'
import {
  isForeignKeyConstraintPrismaError,
  isNotFoundPrismaError,
  isUniqueConstraintPrismaError,
} from 'src/shared/helpers'
import { PaginationQueryType } from 'src/shared/models/request.model'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { HashingService } from 'src/shared/services/hashing.service'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'
import { CannotUpdateOrDeleteYourselfException, RoleNotFoundException, UserAlreadyExistsException } from './user.error'
import { CreateUserBodyType, UpdateUserBodyType } from './user.model'
import { UserRepo } from './user.repo'

@Injectable()
export class UserService {
  constructor(
    private readonly userRepo: UserRepo,
    private readonly hashingService: HashingService,
    private readonly sharedUserRepository: SharedUserRepository,
    private readonly sharedRoleRepository: SharedRoleRepository,
    @Optional() private readonly rbacCacheService?: RbacCacheService,
  ) {}

  // Kiểm tra có tự update/delete chính mình không
  private verifyYourself({ userAgentId, userTargetId }: { userAgentId: number; userTargetId: number }) {
    if (userAgentId === userTargetId) {
      throw CannotUpdateOrDeleteYourselfException
    }
  }

  // Kiểm tra role thực tế của người thực hiện từ DB
  private async verifyRole({ actorUserId, roleIdTarget }: { actorUserId: number; roleIdTarget: number }) {
    const [actor, adminRoleId] = await Promise.all([
      this.sharedUserRepository.findUnique({ id: actorUserId }),
      this.sharedRoleRepository.getAdminRoleId(),
    ])

    if (!actor) {
      throw ForbiddenAccessException
    }

    if (actor.roleId === adminRoleId) {
      return true
    }

    if (roleIdTarget === adminRoleId) {
      throw ForbiddenAccessException
    }

    return true
  }

  // Kiểm tra role tồn tại và chưa xóa mềm
  private async ensureRoleExists(roleId: number) {
    const role = await this.sharedRoleRepository.findById(roleId)
    if (!role) {
      throw RoleNotFoundException
    }
  }

  list(pagination: PaginationQueryType) {
    return this.userRepo.list(pagination)
  }

  async findById(id: number) {
    const user = await this.sharedUserRepository.findUniqueIncludeRolePermissions({ id })
    if (!user) {
      throw NotFoundRecordException
    }

    // Nếu role đã bị khóa hoặc xóa mềm thì trả về user mà không có rolePermissions
    if (!user.role.isActive || user.role.deletedAt !== null) {
      return {
        ...user,
        role: {
          ...user.role,
          permissions: [],
        },
      }
    }

    return user
  }

  async create({ data, createdById }: { data: CreateUserBodyType; createdById: number }) {
    try {
      await this.verifyRole({ actorUserId: createdById, roleIdTarget: data.roleId })
      await this.ensureRoleExists(data.roleId)

      const hashedPassword = await this.hashingService.hash(data.password)
      return await this.userRepo.create({
        createdById,
        data: {
          ...data,
          password: hashedPassword,
        },
      })
    } catch (error) {
      if (isUniqueConstraintPrismaError(error)) {
        throw UserAlreadyExistsException
      }
      if (isForeignKeyConstraintPrismaError(error)) {
        throw RoleNotFoundException
      }
      throw error
    }
  }

  async update({ id, data, updatedById }: { id: number; data: UpdateUserBodyType; updatedById: number }) {
    try {
      this.verifyYourself({ userAgentId: updatedById, userTargetId: id })

      const targetUser = await this.sharedUserRepository.findUnique({ id })
      if (!targetUser) {
        throw NotFoundRecordException
      }

      // Chặn non-ADMIN sửa user đang là ADMIN hoặc nâng cấp user bất kỳ lên ADMIN
      await this.verifyRole({ actorUserId: updatedById, roleIdTarget: targetUser.roleId })
      if (data.roleId !== targetUser.roleId) {
        await this.verifyRole({ actorUserId: updatedById, roleIdTarget: data.roleId })
      }
      await this.ensureRoleExists(data.roleId)

      // Chỉ hash và ghi đè password khi client có truyền lên
      const { password, ...restData } = data
      const updateData: Partial<User> = {
        ...restData,
        updatedById,
      }
      if (password) {
        updateData.password = await this.hashingService.hash(password)
      }

      const updatedUser = await this.userRepo.update({
        id,
        data: updateData,
        revokeSessions: data.status !== UserStatus.ACTIVE || Boolean(password),
      })
      await this.rbacCacheService?.invalidateUser(id)
      return updatedUser
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      if (isUniqueConstraintPrismaError(error)) {
        throw UserAlreadyExistsException
      }
      if (isForeignKeyConstraintPrismaError(error)) {
        throw RoleNotFoundException
      }
      throw error
    }
  }

  async delete({ id, deletedById }: { id: number; deletedById: number }) {
    try {
      this.verifyYourself({ userAgentId: deletedById, userTargetId: id })

      const targetUser = await this.sharedUserRepository.findUnique({ id })
      if (!targetUser) {
        throw NotFoundRecordException
      }

      await this.verifyRole({ actorUserId: deletedById, roleIdTarget: targetUser.roleId })

      await this.userRepo.delete({ id, deletedById })
      await this.rbacCacheService?.invalidateUser(id)
      return {
        message: 'User deleted successfully',
      }
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }
}
