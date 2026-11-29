import { Injectable } from '@nestjs/common'
import { Permission, Role, User } from '@prisma/client'
import { UserStatus } from '../constants/auth.constant'
import { HTTPMethodType } from '../constants/http-method.constant'
import { PrismaService } from '../services/prisma.service'

export type UniqueUserIdentifier = { id: number } | { email: string }

export type UserIncludeRolePermissionsType = User & {
  role: Pick<Role, 'id' | 'name' | 'isActive' | 'deletedAt'> & {
    permissions: Array<Pick<Permission, 'id' | 'name' | 'module' | 'path' | 'method'>>
  }
}

@Injectable()
export class SharedUserRepository {
  constructor(private readonly prismaService: PrismaService) {}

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
    const user = await this.prismaService.user.findFirst({
      where: {
        id: userId,
        status: UserStatus.ACTIVE,
        deletedAt: null,
        role: {
          isActive: true,
          deletedAt: null,
          permissions: {
            some: {
              path,
              method,
              deletedAt: null,
            },
          },
        },
      },
      select: { id: true },
    })

    return Boolean(user)
  }
}
