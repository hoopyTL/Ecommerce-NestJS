import { Controller, Get } from '@nestjs/common'
import { ApiOperation, ApiTags } from '@nestjs/swagger'
import { AppService, HealthCheckResult } from './app.service'
import { ResponseMessage } from './common/decorators/response-message.decorator'

@ApiTags('Health')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('health')
  @ApiOperation({ summary: 'Check API health status' })
  @ResponseMessage('API is healthy')
  getHealthCheck(): HealthCheckResult {
    return this.appService.getHealthCheck()
  }
}
