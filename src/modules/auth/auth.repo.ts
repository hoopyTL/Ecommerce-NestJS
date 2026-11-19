import { Injectable } from '@nestjs/common'
import { User, UserStatus } from '@prisma/client'
import { PrismaService } from 'src/shared/services/prisma.service'
import { RegisterBodyType } from './auth.model'

export interface CreateUserPayload {
  email: RegisterBodyType['email']
  name: RegisterBodyType['name']
  phoneNumber: RegisterBodyType['phoneNumber']
  password: string
  roleId: number
}

@Injectable()
export class AuthRepository {
  constructor(private readonly prismaService: PrismaService) {}

  createUser(data: CreateUserPayload): Promise<User> {
    return this.prismaService.user.create({
      data: {
        ...data,
        status: UserStatus.ACTIVE,
      },
    })
  }
}
