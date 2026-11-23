import { Global, Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { SharedUserRepository } from './repositories/shared-user.repo'
import { EmailService } from './services/email.service'
import { HashingService } from './services/hashing.service'
import { PrismaService } from './services/prisma.service'
import { TokenService } from './services/token.service'
import { TwoFactorService } from './services/two-factor.service'

const sharedServices = [
  PrismaService,
  HashingService,
  EmailService,
  TokenService,
  TwoFactorService,
  SharedUserRepository,
]

@Global()
@Module({
  imports: [JwtModule],
  providers: [...sharedServices],
  exports: [...sharedServices],
})
export class SharedModule {}
