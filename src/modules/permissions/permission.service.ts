import { Injectable, Optional } from '@nestjs/common'
import { NotFoundRecordException } from 'src/shared/error'
import { isNotFoundPrismaError, isUniqueConstraintPrismaError } from 'src/shared/helpers'
import { PaginationQueryType } from 'src/shared/models/request.model'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'
import { PermissionAlreadyExistsException } from './permission.error'
import { CreatePermissionBodyType, UpdatePermissionBodyType } from './permission.model'
import { PermissionRepo } from './permission.repo'

@Injectable()
export class PermissionService {
  constructor(
    private readonly permissionRepo: PermissionRepo,
    @Optional() private readonly rbacCacheService?: RbacCacheService,
  ) {}

  list(query: PaginationQueryType) {
    return this.permissionRepo.list(query)
  }

  async findById(id: number) {
    const permission = await this.permissionRepo.findById(id)
    if (!permission) {
      throw NotFoundRecordException
    }
    return permission
  }

  async create({ data, createdById }: { data: CreatePermissionBodyType; createdById: number }) {
    try {
      return await this.permissionRepo.create({ data, createdById })
    } catch (error) {
      if (isUniqueConstraintPrismaError(error)) {
        throw PermissionAlreadyExistsException
      }
      throw error
    }
  }

  async update({ id, data, updatedById }: { id: number; data: UpdatePermissionBodyType; updatedById: number }) {
    try {
      const { roles, ...permission } = await this.permissionRepo.update({ id, data, updatedById })
      await this.rbacCacheService?.invalidateRoles((roles ?? []).map((role) => role.id))
      return permission
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      if (isUniqueConstraintPrismaError(error)) {
        throw PermissionAlreadyExistsException
      }
      throw error
    }
  }

  async delete({ id, deletedById }: { id: number; deletedById: number }) {
    try {
      const deleted = await this.permissionRepo.delete({ id, deletedById }, false)
      await this.rbacCacheService?.invalidateRoles((deleted.roles ?? []).map((role) => role.id))
      return { message: 'Permission deleted successfully' }
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }
}
