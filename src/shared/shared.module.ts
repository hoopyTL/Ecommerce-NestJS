import { Global, Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { SharedPaymentRepository } from './repositories/shared-payment.repo'
import { SharedRoleRepository } from './repositories/shared-role.repo'
import { SharedUserRepository } from './repositories/shared-user.repo'
import { EmailService } from './services/email.service'
import { HashingService } from './services/hashing.service'
import { PrismaService } from './services/prisma.service'
import { RbacCacheService } from './services/rbac-cache.service'
import { RedisThrottlerStorage } from './services/redis-throttler.storage'
import { S3Service } from './services/s3.service'
import { TokenService } from './services/token.service'
import { TwoFactorService } from './services/two-factor.service'

const sharedServices = [
  PrismaService,
  RbacCacheService,
  RedisThrottlerStorage,
  HashingService,
  EmailService,
  S3Service,
  TokenService,
  TwoFactorService,
  SharedPaymentRepository,
  SharedRoleRepository,
  SharedUserRepository,
]

@Global()
@Module({
  imports: [JwtModule],
  providers: [...sharedServices],
  exports: [...sharedServices],
})
export class SharedModule {}
