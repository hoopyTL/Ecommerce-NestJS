import { Global, Module } from '@nestjs/common'
import { JwtModule } from '@nestjs/jwt'
import { SharedUserRepository } from './repositories/shared-user.repo'
import { EmailService } from './services/email.service'
import { HashingService } from './services/hashing.service'
import { PrismaService } from './services/prisma.service'
import { TokenService } from './services/token.service'

const sharedServices = [PrismaService, HashingService, EmailService, TokenService, SharedUserRepository]

@Global()
@Module({
  imports: [JwtModule],
  providers: [...sharedServices],
  exports: [...sharedServices],
})
export class SharedModule {}
