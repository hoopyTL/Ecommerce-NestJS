import { Module } from '@nestjs/common'
import { AuthController } from './auth.controller'
import { AuthRepository } from './auth.repo'
import { AuthService } from './auth.service'
import { RolesService } from './roles.service'
import { GoogleService } from './google.service'

@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthRepository, RolesService, GoogleService],
})
export class AuthModule {}
