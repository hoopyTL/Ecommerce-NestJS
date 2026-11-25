import { Injectable } from '@nestjs/common'
import { PaginationQueryType } from 'src/shared/models/request.model'
import { RolePermissionsType, RoleType } from 'src/shared/models/shared-role.model'
import { PrismaService } from 'src/shared/services/prisma.service'
import { CreateRoleBodyType, GetRolesResType, UpdateRoleBodyType } from './role.model'

@Injectable()
export class RoleRepo {
  constructor(private readonly prismaService: PrismaService) {}

  async list({ page, limit }: PaginationQueryType): Promise<GetRolesResType> {
    const where = { deletedAt: null }
    const [totalItems, data] = await Promise.all([
      this.prismaService.role.count({ where }),
      this.prismaService.role.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { id: 'desc' },
      }),
    ])

    return { data, totalItems, page, limit, totalPages: Math.ceil(totalItems / limit) }
  }

  findById(id: number): Promise<RolePermissionsType | null> {
    return this.prismaService.role.findUnique({
      where: { id, deletedAt: null },
      include: { permissions: { where: { deletedAt: null }, orderBy: { id: 'asc' } } },
    })
  }

  findPermissionsByIds(permissionIds: number[]): Promise<{ id: number }[]> {
    return this.prismaService.permission.findMany({
      where: { id: { in: permissionIds }, deletedAt: null },
      select: { id: true },
    })
  }

  create({ createdById, data }: { createdById: number; data: CreateRoleBodyType }): Promise<RolePermissionsType> {
    return this.prismaService.role.create({
      data: { ...data, createdById, updatedById: createdById },
      include: { permissions: { where: { deletedAt: null }, orderBy: { id: 'asc' } } },
    })
  }

  update({
    id,
    updatedById,
    data,
  }: {
    id: number
    updatedById: number
    data: UpdateRoleBodyType
  }): Promise<RolePermissionsType> {
    const { permissionIds, ...roleData } = data
    return this.prismaService.role.update({
      where: { id, deletedAt: null },
      data: {
        ...roleData,
        updatedById,
        // Thay toàn bộ quyền; [] gỡ hết liên kết, không xóa Permission.
        permissions: { set: permissionIds.map((permissionId) => ({ id: permissionId })) },
      },
      include: { permissions: { where: { deletedAt: null }, orderBy: { id: 'asc' } } },
    })
  }

  delete({ id, deletedById }: { id: number; deletedById: number }, isHard = false): Promise<RoleType> {
    return isHard
      ? this.prismaService.role.delete({
          where: { id },
        })
      : this.prismaService.role.update({
          where: { id, deletedAt: null },
          data: { deletedAt: new Date(), deletedById },
        })
  }
}
