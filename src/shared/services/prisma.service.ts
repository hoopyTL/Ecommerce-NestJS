import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { PrismaClient } from '@prisma/client'

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name)

  constructor() {
    super({
      log: ['warn', 'error', 'info'],
    })
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect()
      this.logger.log('Connected to PostgreSQL database via Prisma')
    } catch (error) {
      this.logger.warn(
        `Database connection deferred (PostgreSQL may not be running yet): ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect()
  }
}
