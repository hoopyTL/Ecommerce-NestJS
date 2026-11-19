import { Global, Module } from '@nestjs/common'
import { SharedUserRepository } from './repositories/shared-user.repo'
import { HashingService } from './services/hashing.service'
import { PrismaService } from './services/prisma.service'

const sharedServices = [PrismaService, HashingService, SharedUserRepository]

@Global()
@Module({
  providers: [...sharedServices],
  exports: [...sharedServices],
})
export class SharedModule {}
