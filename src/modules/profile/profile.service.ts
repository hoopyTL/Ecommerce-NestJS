import { Injectable } from '@nestjs/common'
import { UserStatus } from 'src/shared/constants/auth.constant'
import { InvalidPasswordException, NotFoundRecordException, UserNotActiveException } from 'src/shared/error'
import { isNotFoundPrismaError } from 'src/shared/helpers'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { HashingService } from 'src/shared/services/hashing.service'
import { ChangePasswordBodyType, UpdateMeBodyType } from './profile.model'

@Injectable()
export class ProfileService {
  constructor(
    private readonly sharedUserRepository: SharedUserRepository,
    private readonly hashingService: HashingService,
  ) {}

  private ensureActiveUser<T extends { status: string }>(user: T | null): T {
    if (!user) {
      throw NotFoundRecordException
    }
    if (user.status !== UserStatus.ACTIVE) {
      throw UserNotActiveException
    }
    return user
  }

  async getProfile(userId: number) {
    const user = this.ensureActiveUser(await this.sharedUserRepository.findUniqueIncludeRolePermissions({ id: userId }))

    if (!user.role.isActive || user.role.deletedAt !== null) {
      return {
        ...user,
        role: {
          ...user.role,
          permissions: [],
        },
      }
    }

    return user
  }

  async updateProfile({ userId, body }: { userId: number; body: UpdateMeBodyType }) {
    this.ensureActiveUser(await this.sharedUserRepository.findUnique({ id: userId }))

    try {
      return await this.sharedUserRepository.update(
        { id: userId },
        {
          ...body,
          updatedById: userId,
        },
      )
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }

  async changePassword({ userId, body }: { userId: number; body: ChangePasswordBodyType }) {
    const user = this.ensureActiveUser(await this.sharedUserRepository.findUnique({ id: userId }))

    const isPasswordMatch = await this.hashingService.compare(body.password, user.password)
    if (!isPasswordMatch) {
      throw InvalidPasswordException
    }

    const hashedPassword = await this.hashingService.hash(body.newPassword)

    try {
      await this.sharedUserRepository.update(
        { id: userId },
        {
          password: hashedPassword,
          updatedById: userId,
        },
      )
      return {
        message: 'Password changed successfully',
      }
    } catch (error) {
      if (isNotFoundPrismaError(error)) {
        throw NotFoundRecordException
      }
      throw error
    }
  }
}
