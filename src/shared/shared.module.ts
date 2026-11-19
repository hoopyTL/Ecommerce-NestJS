import { Global, Module } from '@nestjs/common'
import { SharedUserRepository } from './repositories/shared-user.repo'
import { EmailService } from './services/email.service'
import { HashingService } from './services/hashing.service'
import { PrismaService } from './services/prisma.service'

const sharedServices = [PrismaService, HashingService, EmailService, SharedUserRepository]

@Global()
@Module({
  providers: [...sharedServices],
  exports: [...sharedServices],
})
export class SharedModule {}
