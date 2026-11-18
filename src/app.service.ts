import { Injectable } from '@nestjs/common'
import { envConfig } from './shared/config/env.config'

export interface HealthCheckResult {
  status: string
  app: string
  environment: string
  uptime: number
}

@Injectable()
export class AppService {
  getHealthCheck(): HealthCheckResult {
    return {
      status: 'ok',
      app: envConfig.APP_NAME,
      environment: envConfig.NODE_ENV,
      uptime: Math.floor(process.uptime()),
    }
  }
}
