import { Injectable } from '@nestjs/common'
import { User } from '@prisma/client'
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
}
