import { Injectable } from '@nestjs/common'
import { PaginationQueryType } from 'src/shared/models/request.model'
import { PermissionType } from 'src/shared/models/shared-permission.model'
import { PrismaService } from 'src/shared/services/prisma.service'
import { CreatePermissionBodyType, GetPermissionsResType, UpdatePermissionBodyType } from './permission.model'

export type PermissionWithRoleIds = PermissionType & {
  roles: Array<{ id: number }>
}

@Injectable()
export class PermissionRepo {
  constructor(private readonly prismaService: PrismaService) {}

  async list({ page, limit }: PaginationQueryType): Promise<GetPermissionsResType> {
    const where = { deletedAt: null }
    const [totalItems, data] = await Promise.all([
      this.prismaService.permission.count({ where }),
      this.prismaService.permission.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { id: 'desc' },
      }),
    ])

    return { data, totalItems, page, limit, totalPages: Math.ceil(totalItems / limit) }
  }

  findById(id: number): Promise<PermissionType | null> {
    return this.prismaService.permission.findUnique({
      where: { id, deletedAt: null },
    })
  }

  create({ createdById, data }: { createdById: number; data: CreatePermissionBodyType }): Promise<PermissionType> {
    return this.prismaService.permission.create({
      data: {
        ...data,
        createdById,
        updatedById: createdById,
      },
    })
  }

  update({
    id,
    updatedById,
    data,
  }: {
    id: number
    updatedById: number
    data: UpdatePermissionBodyType
  }): Promise<PermissionWithRoleIds> {
    return this.prismaService.permission.update({
      where: { id, deletedAt: null },
      data: { ...data, updatedById },
      include: {
        roles: {
          select: { id: true },
        },
      },
    })
  }

  delete({ id, deletedById }: { id: number; deletedById: number }, isHard = false): Promise<PermissionWithRoleIds> {
    return isHard
      ? this.prismaService.permission.delete({
          where: { id },
          include: {
            roles: {
              select: { id: true },
            },
          },
        })
      : this.prismaService.permission.update({
          where: { id, deletedAt: null },
          data: { deletedAt: new Date(), deletedById },
          include: {
            roles: {
              select: { id: true },
            },
          },
        })
  }
}
