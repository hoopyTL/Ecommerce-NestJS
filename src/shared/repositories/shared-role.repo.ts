import { Injectable } from '@nestjs/common'
import { Role } from '@prisma/client'
import { RoleName } from '../constants/role.constant'
import { PrismaService } from '../services/prisma.service'

@Injectable()
export class SharedRoleRepository {
  private clientRoleId: number | null = null
  private adminRoleId: number | null = null

  constructor(private readonly prismaService: PrismaService) {}

  private async getRoleIdByName(roleName: string): Promise<number> {
    const role = await this.prismaService.role.findFirstOrThrow({
      where: {
        name: roleName,
        deletedAt: null,
      },
      select: { id: true },
    })

    return role.id
  }

  async getClientRoleId(): Promise<number> {
    if (this.clientRoleId) {
      return this.clientRoleId
    }

    this.clientRoleId = await this.getRoleIdByName(RoleName.Client)
    return this.clientRoleId
  }

  async getAdminRoleId(): Promise<number> {
    if (this.adminRoleId) {
      return this.adminRoleId
    }

    this.adminRoleId = await this.getRoleIdByName(RoleName.Admin)
    return this.adminRoleId
  }

  findById(id: number): Promise<Role | null> {
    return this.prismaService.role.findFirst({
      where: {
        id,
        deletedAt: null,
      },
    })
  }
}
