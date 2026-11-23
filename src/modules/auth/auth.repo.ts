import { Injectable } from '@nestjs/common'
import { Device, RefreshToken, Role, User, UserStatus, VerificationCode } from '@prisma/client'
import { TypeOfVerificationCodeType } from 'src/shared/constants/auth.constant'
import { UniqueUserIdentifier } from 'src/shared/repositories/shared-user.repo'
import { PrismaService } from 'src/shared/services/prisma.service'
import { DeviceType, RegisterBodyType } from './auth.model'

export interface CreateUserPayload {
  email: RegisterBodyType['email']
  name: RegisterBodyType['name']
  phoneNumber: RegisterBodyType['phoneNumber']
  password: string
  roleId: number
  avatar?: string | null
}

export interface CreateVerificationCodePayload {
  email: string
  code: string
  type: TypeOfVerificationCodeType
  expiresAt: Date
}

export type VerificationCodeUniqueWhere =
  | { id: number }
  | {
      email_type: {
        email: string
        type: TypeOfVerificationCodeType
      }
    }

export interface CreateRefreshTokenPayload {
  token: string
  userId: number
  deviceId: number
  expiresAt: Date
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

  createUserIncludeRole(data: CreateUserPayload): Promise<User & { role: Role }> {
    return this.prismaService.user.create({
      data: {
        ...data,
        status: UserStatus.ACTIVE,
      },
      include: {
        role: true,
      },
    })
  }

  createVerificationCode(payload: CreateVerificationCodePayload): Promise<VerificationCode> {
    return this.prismaService.verificationCode.upsert({
      where: {
        email_type: {
          email: payload.email,
          type: payload.type,
        },
      },
      create: payload,
      update: {
        code: payload.code,
        expiresAt: payload.expiresAt,
      },
    })
  }

  findUniqueVerificationCode(where: VerificationCodeUniqueWhere): Promise<VerificationCode | null> {
    return this.prismaService.verificationCode.findUnique({
      where,
    })
  }

  deleteVerificationCode(where: VerificationCodeUniqueWhere): Promise<VerificationCode> {
    return this.prismaService.verificationCode.delete({
      where,
    })
  }

  createDevice(data: Pick<DeviceType, 'userId' | 'userAgent' | 'ip'>): Promise<Device> {
    return this.prismaService.device.create({
      data,
    })
  }

  createRefreshToken(payload: CreateRefreshTokenPayload): Promise<RefreshToken> {
    return this.prismaService.refreshToken.create({
      data: payload,
    })
  }

  findUniqueUserIncludeRole(where: UniqueUserIdentifier): Promise<(User & { role: Role }) | null> {
    return this.prismaService.user.findFirst({
      where: {
        ...where,
        deletedAt: null,
      },
      include: {
        role: true,
      },
    })
  }

  // join with user and role table
  findUniqueRefreshTokenIncludeUserRole(where: {
    token: string
  }): Promise<(RefreshToken & { user: User & { role: Role } }) | null> {
    return this.prismaService.refreshToken.findUnique({
      where,
      include: {
        user: {
          include: {
            role: true,
          },
        },
      },
    })
  }

  updateDevice(
    deviceId: number,
    data: Partial<Pick<DeviceType, 'ip' | 'userAgent' | 'lastActive' | 'isActive'>>,
  ): Promise<Device> {
    return this.prismaService.device.update({
      where: { id: deviceId },
      data,
    })
  }

  deleteRefreshToken(where: { token: string }): Promise<RefreshToken> {
    return this.prismaService.refreshToken.delete({
      where,
    })
  }

  updateUser(where: { id: number }, data: Partial<Pick<User, 'password' | 'totpSecret' | 'status'>>): Promise<User> {
    return this.prismaService.user.update({
      where,
      data,
    })
  }
}
