import { BullModule } from '@nestjs/bullmq'
import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common'
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE, ApplicationConfig } from '@nestjs/core'
import { ScheduleModule } from '@nestjs/schedule'
import { ThrottlerModule } from '@nestjs/throttler'
import { AcceptLanguageResolver, I18nModule, QueryResolver } from 'nestjs-i18n'
import { LoggerModule } from 'nestjs-pino'
import { ZodSerializerInterceptor, ZodValidationPipe } from 'nestjs-zod'
import * as path from 'path'
import { AppController } from './app.controller'
import { AppService } from './app.service'
import { HttpExceptionFilter } from './common/filters/http-exception.filter'
import { AccessTokenGuard } from './common/guards/access-token.guard'
import { AppThrottlerGuard } from './common/guards/app-throttler.guard'
import { TransformInterceptor } from './common/interceptors/transform.interceptor'
import { SharedModule } from './shared/shared.module'
import { AuthModule } from './modules/auth/auth.module'
import { LanguageModule } from './modules/languages/language.module'
import { PermissionModule } from './modules/permissions/permission.module'
import { ProfileModule } from './modules/profile/profile.module'
import { RoleModule } from './modules/roles/role.module'
import { UserModule } from './modules/user/user.module'
import { MediaModule } from './modules/media/media.module'
import { BrandModule } from './modules/brand/brand.module'
import { BrandTranslationModule } from './modules/brand-translation/brand-translation.module'
import { CategoryModule } from './modules/category/category.module'
import { CategoryTranslationModule } from './modules/category-translation/category-translation.module'
import { ProductModule } from './modules/product/product.module'
import { ProductTranslationModule } from './modules/product-translation/product-translation.module'
import { CartModule } from './modules/cart/cart.module'
import { OrderModule } from './modules/order/order.module'
import { PaymentModule } from './modules/payment/payment.module'
import { MaintenanceModule } from './modules/maintenance/maintenance.module'
import { envConfig } from './shared/config/env.config'
import { buildPinoHttpOptions } from './shared/config/logger.config'
import { parseRedisConnectionOptions } from './shared/config/redis.config'
import { RequestContextMiddleware } from './shared/logger/request-context.middleware'
import { RedisThrottlerStorage } from './shared/services/redis-throttler.storage'
@Module({
  imports: [
    LoggerModule.forRoot({
      pinoHttp: buildPinoHttpOptions(),
    }),
    ScheduleModule.forRoot(),
    I18nModule.forRoot({
      fallbackLanguage: 'en',
      loaderOptions: {
        path: path.join(__dirname, '/i18n/'),
        watch: true,
      },
      resolvers: [{ use: QueryResolver, options: ['lang'] }, AcceptLanguageResolver],
    }),
    SharedModule,
    ThrottlerModule.forRootAsync({
      inject: [RedisThrottlerStorage],
      useFactory: (redisThrottlerStorage: RedisThrottlerStorage) => ({
        storage: redisThrottlerStorage,
        errorMessage: 'Error.TooManyRequests',
        throttlers: [
          {
            name: 'default',
            ttl: 60_000,
            limit: 100,
          },
        ],
      }),
    }),
    AuthModule,
    LanguageModule,
    PermissionModule,
    RoleModule,
    ProfileModule,
    UserModule,
    MediaModule,
    BrandModule,
    BrandTranslationModule,
    CategoryModule,
    CategoryTranslationModule,
    ProductModule,
    ProductTranslationModule,
    CartModule,
    OrderModule,
    PaymentModule,
    MaintenanceModule,
    ...(envConfig.REDIS_URL
      ? [
          BullModule.forRoot({
            connection: parseRedisConnectionOptions(envConfig.REDIS_URL),
          }),
        ]
      : []),
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_PIPE,
      useClass: ZodValidationPipe,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ZodSerializerInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: HttpExceptionFilter,
    },
    {
      provide: APP_GUARD,
      useClass: AppThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AccessTokenGuard,
    },
  ],
})
export class AppModule implements NestModule {
  constructor(private readonly applicationConfig: ApplicationConfig) {}

  configure(consumer: MiddlewareConsumer): void {
    const prefix = this.applicationConfig.getGlobalPrefix()
    const wildcardPath = prefix ? '{/*splat}' : '/{*splat}'
    consumer.apply(RequestContextMiddleware).forRoutes({
      path: wildcardPath,
      method: RequestMethod.ALL,
    })
  }
}
