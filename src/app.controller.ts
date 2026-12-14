import { Controller, Get } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { AppService, HealthCheckResult } from './app.service'
import { IsPublic } from './common/decorators/is-public.decorator'
import { ResponseMessage } from './common/decorators/response-message.decorator'

@ApiTags('Health')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('health')
  @IsPublic()
  @SkipThrottle()
  @ApiOperation({ summary: 'Check API health status' })
  @ResponseMessage('API is healthy')
  getHealthCheck(): HealthCheckResult {
    return this.appService.getHealthCheck()
  }
}
