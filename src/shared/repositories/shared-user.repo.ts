import { Injectable, Optional } from '@nestjs/common'
import { Permission, Role, User } from '@prisma/client'
import { UserStatus } from '../constants/auth.constant'
import { HTTPMethodType } from '../constants/http-method.constant'
import { PrismaService } from '../services/prisma.service'
import { formatRbacRouteKey, RbacCacheService } from '../services/rbac-cache.service'

export type UniqueUserIdentifier = { id: number } | { email: string }

export type UserIncludeRolePermissionsType = User & {
  role: Pick<Role, 'id' | 'name' | 'isActive' | 'deletedAt'> & {
    permissions: Array<Pick<Permission, 'id' | 'name' | 'module' | 'path' | 'method'>>
  }
}

@Injectable()
export class SharedUserRepository {
  constructor(
    private readonly prismaService: PrismaService,
    @Optional() private readonly rbacCacheService?: RbacCacheService,
  ) {}

  findUnique(where: UniqueUserIdentifier): Promise<User | null> {
    return this.prismaService.user.findFirst({
      where: {
        ...where,
        deletedAt: null,
      },
    })
  }

  findUniqueIncludeRolePermissions(where: UniqueUserIdentifier): Promise<UserIncludeRolePermissionsType | null> {
    return this.prismaService.user.findFirst({
      where: {
        ...where,
        deletedAt: null,
      },
      include: {
        role: {
          select: {
            id: true,
            name: true,
            isActive: true,
            deletedAt: true,
            permissions: {
              where: {
                deletedAt: null,
              },
              select: {
                id: true,
                name: true,
                module: true,
                path: true,
                method: true,
              },
            },
          },
        },
      },
    })
  }

  update(where: { id: number }, data: Partial<User>): Promise<User> {
    return this.prismaService.user.update({
      where: {
        ...where,
        deletedAt: null,
      },
      data,
    })
  }

  async canAccessRoute(userId: number, path: string, method: HTTPMethodType): Promise<boolean> {
    // Tier 1: live user status and roleId (never trust JWT roleId)
    let userEntry = this.rbacCacheService ? await this.rbacCacheService.getUser(userId) : null

    if (!userEntry) {
      const user = await this.prismaService.user.findFirst({
        where: {
          id: userId,
          deletedAt: null,
        },
        select: {
          status: true,
          roleId: true,
        },
      })

      userEntry = user
        ? { isActive: user.status === UserStatus.ACTIVE, roleId: user.roleId }
        : { isActive: false, roleId: null }

      if (this.rbacCacheService) {
        await this.rbacCacheService.setUser(userId, userEntry)
      }
    }

    if (!userEntry.isActive || userEntry.roleId === null) {
      return false
    }

    // Tier 2: active role permissions
    const roleId = userEntry.roleId
    let roleEntry = this.rbacCacheService ? await this.rbacCacheService.getRole(roleId) : null

    if (!roleEntry) {
      const role = await this.prismaService.role.findFirst({
        where: {
          id: roleId,
          deletedAt: null,
        },
        select: {
          isActive: true,
          permissions: {
            where: {
              deletedAt: null,
            },
            select: {
              method: true,
              path: true,
            },
          },
        },
      })

      roleEntry = role
        ? {
            isActive: role.isActive,
            routes: role.isActive
              ? role.permissions.map((permission) => formatRbacRouteKey(permission.method, permission.path))
              : [],
          }
        : { isActive: false, routes: [] }

      if (this.rbacCacheService) {
        await this.rbacCacheService.setRole(roleId, roleEntry)
      }
    }

    if (!roleEntry.isActive) {
      return false
    }

    return roleEntry.routes.includes(formatRbacRouteKey(method, path))
  }
}
