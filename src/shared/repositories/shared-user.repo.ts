import { Injectable } from '@nestjs/common'
import { User } from '@prisma/client'
import { UserStatus } from '../constants/auth.constant'
import { HTTPMethodType } from '../constants/http-method.constant'
import { PrismaService } from '../services/prisma.service'

export type UniqueUserIdentifier = { id: number } | { email: string }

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
