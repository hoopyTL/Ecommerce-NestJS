import { Injectable, Optional } from '@nestjs/common'
import { RoleName } from 'src/shared/constants/role.constant'
import { NotFoundRecordException } from 'src/shared/error'
import { isNotFoundPrismaError, isUniqueConstraintPrismaError } from 'src/shared/helpers'
import { PaginationQueryType } from 'src/shared/models/request.model'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'
import {
  InvalidPermissionIdsException,
  ProhibitedActionOnBaseRoleException,
  RoleAlreadyExistsException,
} from './role.error'
import { CreateRoleBodyType, UpdateRoleBodyType } from './role.model'
import { RoleRepo } from './role.repo'

const BASE_ROLE_NAMES = new Set<string>(Object.values(RoleName))

@Injectable()
export class RoleService {
  constructor(
    private readonly roleRepo: RoleRepo,
    @Optional() private readonly rbacCacheService?: RbacCacheService,
  ) {}

  list(query: PaginationQueryType) {
    return this.roleRepo.list(query)
  }

  async findById(id: number) {
    const role = await this.roleRepo.findById(id)
    if (!role) {
      throw NotFoundRecordException
    }
    return role
  }

  async create({ data, createdById }: { data: CreateRoleBodyType; createdById: number }) {
    try {
      return await this.roleRepo.create({ data, createdById })
    } catch (error) {
      if (isUniqueConstraintPrismaError(error)) {
        throw RoleAlreadyExistsException
      }
      throw error
    }
  }

  async update({ id, data, updatedById }: { id: number; data: UpdateRoleBodyType; updatedById: number }) {
    try {
      const role = await this.findById(id)
      // Không sửa ADMIN hoặc đổi tên role gốc.
      if (role.name === RoleName.Admin || (BASE_ROLE_NAMES.has(role.name) && data.name !== role.name)) {
        throw ProhibitedActionOnBaseRoleException
      }

      // Loại ID trùng để đối chiếu số lượng quyền chính xác.
      const permissionIds = [...new Set(data.permissionIds)]
      if (permissionIds.length > 0) {
        // Chỉ chấp nhận quyền tồn tại và chưa xóa mềm.
        const permissions = await this.roleRepo.findPermissionsByIds(permissionIds)
        if (permissions.length !== permissionIds.length) {
          throw InvalidPermissionIdsException
        }
      }

      const updatedRole = await this.roleRepo.update({ id, data: { ...data, permissionIds }, updatedById })
      await this.rbacCacheService?.invalidateRole(id)
      return updatedRole
    } catch (error) {
      // Role có thể bị xóa sau bước kiểm tra ban đầu.
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      if (isUniqueConstraintPrismaError(error)) {
        throw RoleAlreadyExistsException
      }
      throw error
    }
  }

  async delete({ id, deletedById }: { id: number; deletedById: number }) {
    try {
      const role = await this.findById(id)
      if (BASE_ROLE_NAMES.has(role.name)) {
        throw ProhibitedActionOnBaseRoleException
      }

      await this.roleRepo.delete({ id, deletedById }, false)
      await this.rbacCacheService?.invalidateRole(id)
      return { message: 'Role deleted successfully' }
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }
}
