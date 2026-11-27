import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { Request } from 'express'
import { IS_PUBLIC_KEY, REQUEST_USER_KEY, SKIP_PERMISSION_KEY } from 'src/shared/constants/auth.constant'
import { HTTPMethod, HTTPMethodType } from 'src/shared/constants/http-method.constant'
import { ForbiddenAccessException } from 'src/shared/error'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { TokenService } from 'src/shared/services/token.service'
import { AccessTokenPayload } from 'src/shared/types/jwt.type'

const SUPPORTED_HTTP_METHODS = new Set<string>(Object.values(HTTPMethod))

function isSupportedHttpMethod(method: string): method is HTTPMethodType {
  return SUPPORTED_HTTP_METHODS.has(method)
}

function getRoutePath(request: Request): string | undefined {
  const rawPath = (request.route as { path?: unknown } | undefined)?.path
  if (typeof rawPath !== 'string' || rawPath.length === 0) {
    return undefined
  }
  return rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath
}

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
    private readonly sharedUserRepository: SharedUserRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()]
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)
    if (isPublic) {
      return true
    }

    const request = context.switchToHttp().getRequest<Request>()
    const decodedAccessToken = await this.verifyAccessToken(request)
    request[REQUEST_USER_KEY] = decodedAccessToken

    const skipPermission = this.reflector.getAllAndOverride<boolean>(SKIP_PERMISSION_KEY, targets)
    if (skipPermission) {
      return true
    }

    const path = getRoutePath(request)
    const method = (request.method ?? '').toUpperCase()
    if (!path || !isSupportedHttpMethod(method)) {
      throw ForbiddenAccessException
    }

    const canAccess = await this.sharedUserRepository.canAccessRoute(decodedAccessToken.userId, path, method)
    if (!canAccess) {
      throw ForbiddenAccessException
    }

    return true
  }

  private async verifyAccessToken(request: Request): Promise<AccessTokenPayload> {
    const authHeader = request.headers.authorization
    const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : undefined

    if (!accessToken) {
      throw new UnauthorizedException('Access token is required')
    }

    try {
      return await this.tokenService.verifyAccessToken(accessToken)
    } catch {
      throw new UnauthorizedException('Invalid access token')
    }
  }
}
