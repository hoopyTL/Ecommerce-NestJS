import { Injectable } from '@nestjs/common'
import { User } from '@prisma/client'
import { PaginationQueryType } from 'src/shared/models/request.model'
import { PrismaService } from 'src/shared/services/prisma.service'
import { CreateUserBodyType, GetUsersResType } from './user.model'

@Injectable()
export class UserRepo {
  constructor(private readonly prismaService: PrismaService) {}

  async list(pagination: PaginationQueryType): Promise<GetUsersResType> {
    const skip = (pagination.page - 1) * pagination.limit
    const take = pagination.limit

    const [totalItems, data] = await Promise.all([
      this.prismaService.user.count({
        where: { deletedAt: null },
      }),
      this.prismaService.user.findMany({
        where: { deletedAt: null },
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        omit: {
          password: true,
          totpSecret: true,
        },
        include: {
          role: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      }),
    ])

    return {
      data,
      totalItems,
      page: pagination.page,
      limit: pagination.limit,
      totalPages: Math.ceil(totalItems / pagination.limit),
    }
  }

  create({ createdById, data }: { createdById: number | null; data: CreateUserBodyType }): Promise<User> {
    return this.prismaService.user.create({
      data: {
        ...data,
        createdById,
      },
    })
  }

  update({
    id,
    data,
    revokeSessions = false,
  }: {
    id: number
    data: Partial<User>
    revokeSessions?: boolean
  }): Promise<User> {
    if (!revokeSessions) {
      return this.prismaService.user.update({
        where: { id, deletedAt: null },
        data,
      })
    }

    // Thu hồi toàn bộ RefreshToken trong cùng transaction khi khóa hoặc vô hiệu hóa user
    return this.prismaService.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id, deletedAt: null },
        data,
      })
      await tx.refreshToken.deleteMany({
        where: { userId: id },
      })
      return updatedUser
    })
  }

  delete({ id, deletedById }: { id: number; deletedById: number }, isHard?: boolean): Promise<User> {
    if (isHard) {
      return this.prismaService.user.delete({
        where: { id },
      })
    }

    // Xóa mềm user và thu hồi toàn bộ RefreshToken trong cùng transaction
    return this.prismaService.$transaction(async (tx) => {
      const deletedUser = await tx.user.update({
        where: { id, deletedAt: null },
        data: {
          deletedAt: new Date(),
          deletedById,
        },
      })
      await tx.refreshToken.deleteMany({
        where: { userId: id },
      })
      return deletedUser
    })
  }
}
