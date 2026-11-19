import { Injectable } from '@nestjs/common'
import { Device, RefreshToken, User, UserStatus, VerificationCode } from '@prisma/client'
import { TypeOfVerificationCodeType } from 'src/shared/constants/auth.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { RegisterBodyType } from './auth.model'

export interface CreateUserPayload {
  email: RegisterBodyType['email']
  name: RegisterBodyType['name']
  phoneNumber: RegisterBodyType['phoneNumber']
  password: string
  roleId: number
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

  createDevice(data: { userId: number; userAgent: string; ip: string }): Promise<Device> {
    return this.prismaService.device.create({
      data,
    })
  }

  createRefreshToken(payload: CreateRefreshTokenPayload): Promise<RefreshToken> {
    return this.prismaService.refreshToken.create({
      data: payload,
    })
  }
}
