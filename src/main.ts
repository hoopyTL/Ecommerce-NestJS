import { Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { NestExpressApplication } from '@nestjs/platform-express'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import helmet from 'helmet'
import { cleanupOpenApiDoc } from 'nestjs-zod'
import { AppModule } from './app.module'
import { envConfig } from './shared/config/env.config'

async function bootstrap() {
  const logger = new Logger('Bootstrap')
  const app = await NestFactory.create<NestExpressApplication>(AppModule)

  app.set('trust proxy', envConfig.TRUST_PROXY)
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  )
  app.enableCors()
  app.setGlobalPrefix(envConfig.API_PREFIX)

  const swaggerConfig = new DocumentBuilder()
    .setTitle(envConfig.APP_NAME)
    .setDescription('Multi-vendor E-commerce REST API documentation')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build()

  const document = cleanupOpenApiDoc(SwaggerModule.createDocument(app, swaggerConfig))
  SwaggerModule.setup('docs', app, document)

  app.enableShutdownHooks()
  await app.listen(envConfig.PORT)
  logger.log(`Application is running on: http://localhost:${envConfig.PORT}/${envConfig.API_PREFIX}`)
  logger.log(`Swagger UI available at: http://localhost:${envConfig.PORT}/docs`)
}

void bootstrap()
