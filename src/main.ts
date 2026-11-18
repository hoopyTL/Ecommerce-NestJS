import { Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import helmet from 'helmet'
import { patchNestJsSwagger } from 'nestjs-zod'
import { AppModule } from './app.module'
import { envConfig } from './shared/config/env.config'

async function bootstrap() {
  const logger = new Logger('Bootstrap')
  const app = await NestFactory.create(AppModule)

  app.use(helmet())
  app.enableCors()
  app.setGlobalPrefix(envConfig.API_PREFIX)

  patchNestJsSwagger()
  const swaggerConfig = new DocumentBuilder()
    .setTitle(envConfig.APP_NAME)
    .setDescription('Multi-vendor E-commerce REST API documentation')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build()

  const document = SwaggerModule.createDocument(app, swaggerConfig)
  SwaggerModule.setup('docs', app, document)

  await app.listen(envConfig.PORT)
  logger.log(`🚀 Application is running on: http://localhost:${envConfig.PORT}/${envConfig.API_PREFIX}`)
  logger.log(`📚 Swagger UI available at: http://localhost:${envConfig.PORT}/docs`)
}

void bootstrap()
