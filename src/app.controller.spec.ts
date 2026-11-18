import { Test, TestingModule } from '@nestjs/testing'
import { AppController } from './app.controller'
import { AppService } from './app.service'

describe('AppController', () => {
  let appController: AppController

  beforeEach(async () => {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [AppService],
    }).compile()

    appController = app.get<AppController>(AppController)
  })

  describe('getHealthCheck', () => {
    it('should return health status ok', () => {
      const result = appController.getHealthCheck()
      expect(result.status).toBe('ok')
      expect(typeof result.uptime).toBe('number')
    })
  })
})
