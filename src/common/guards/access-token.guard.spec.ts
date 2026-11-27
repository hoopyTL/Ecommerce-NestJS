import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { IS_PUBLIC_KEY, REQUEST_USER_KEY, SKIP_PERMISSION_KEY } from 'src/shared/constants/auth.constant'
import { HTTPMethod } from 'src/shared/constants/http-method.constant'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { TokenService } from 'src/shared/services/token.service'
import { AccessTokenGuard } from './access-token.guard'

describe('AccessTokenGuard', () => {
  let guard: AccessTokenGuard
  let reflector: jest.Mocked<Reflector>
  let tokenService: jest.Mocked<TokenService>
  let sharedUserRepository: jest.Mocked<SharedUserRepository>

  const validPayload = {
    userId: 1,
    deviceId: 10,
    roleId: 2,
    roleName: 'CLIENT',
    uuid: 'uuid-1',
    iat: 1000,
    exp: 2000,
  }

  const createMockContext = ({
    headers = {},
    method = 'GET',
    routePath = '/api/v1/roles/:roleId',
  }: {
    headers?: Record<string, string | undefined>
    method?: string
    routePath?: string | null
  } = {}) => {
    const request: Record<string, unknown> = {
      headers,
      method,
      route: routePath !== null ? { path: routePath } : undefined,
    }
    const context = {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext

    return { context, request }
  }

  const mockMetadata = ({ isPublic = false, skipPermission = false } = {}) => {
    reflector.getAllAndOverride.mockImplementation((key: string) => {
      if (key === IS_PUBLIC_KEY) return isPublic
      if (key === SKIP_PERMISSION_KEY) return skipPermission
      return undefined
    })
  }

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn(),
    } as unknown as jest.Mocked<Reflector>

    tokenService = {
      verifyAccessToken: jest.fn(),
    } as unknown as jest.Mocked<TokenService>

    sharedUserRepository = {
      findUnique: jest.fn(),
      canAccessRoute: jest.fn(),
    } as unknown as jest.Mocked<SharedUserRepository>

    guard = new AccessTokenGuard(reflector, tokenService, sharedUserRepository)
  })

  it('allows access when route is marked as @IsPublic()', async () => {
    mockMetadata({ isPublic: true })
    const { context } = createMockContext()

    const result = await guard.canActivate(context)

    expect(result).toBe(true)
    expect(tokenService.verifyAccessToken.mock.calls.length).toBe(0)
    expect(sharedUserRepository.canAccessRoute.mock.calls.length).toBe(0)
  })

  it('throws UnauthorizedException when Authorization header is missing', async () => {
    mockMetadata()
    const { context } = createMockContext()

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException)
    expect(sharedUserRepository.canAccessRoute.mock.calls.length).toBe(0)
  })

  it('throws UnauthorizedException on @SkipPermission() route when token is missing or invalid', async () => {
    mockMetadata({ skipPermission: true })
    const { context: missingCtx } = createMockContext()
    await expect(guard.canActivate(missingCtx)).rejects.toThrow(UnauthorizedException)

    tokenService.verifyAccessToken.mockRejectedValue(new Error('invalid token'))
    const { context: invalidCtx } = createMockContext({ headers: { authorization: 'Bearer bad_token' } })
    await expect(guard.canActivate(invalidCtx)).rejects.toThrow(UnauthorizedException)
    expect(sharedUserRepository.canAccessRoute.mock.calls.length).toBe(0)
  })

  it('attaches decoded user payload and skips DB permission check on @SkipPermission() route with valid token', async () => {
    mockMetadata({ skipPermission: true })
    tokenService.verifyAccessToken.mockResolvedValue(validPayload)
    const { context, request } = createMockContext({
      headers: { authorization: 'Bearer valid_token' },
      method: 'POST',
      routePath: '/api/v1/auth/logout',
    })

    const result = await guard.canActivate(context)

    expect(result).toBe(true)
    expect(request[REQUEST_USER_KEY]).toEqual(validPayload)
    expect(tokenService.verifyAccessToken.mock.calls[0][0]).toBe('valid_token')
    expect(sharedUserRepository.canAccessRoute.mock.calls.length).toBe(0)
  })

  it('allows protected route when user has active matching permission in DB', async () => {
    mockMetadata()
    tokenService.verifyAccessToken.mockResolvedValue(validPayload)
    sharedUserRepository.canAccessRoute.mockResolvedValue(true)
    const { context, request } = createMockContext({
      headers: { authorization: 'Bearer valid_token' },
      method: 'GET',
      routePath: '/api/v1/roles/:roleId',
    })

    const result = await guard.canActivate(context)

    expect(result).toBe(true)
    expect(request[REQUEST_USER_KEY]).toEqual(validPayload)
    expect(sharedUserRepository.canAccessRoute.mock.calls[0]).toEqual([
      validPayload.userId,
      '/api/v1/roles/:roleId',
      HTTPMethod.GET,
    ])
  })

  it('throws ForbiddenException (Error.Forbidden) when user lacks permission or user/role is inactive', async () => {
    mockMetadata()
    tokenService.verifyAccessToken.mockResolvedValue({ ...validPayload, roleId: 1, roleName: 'ADMIN' })
    sharedUserRepository.canAccessRoute.mockResolvedValue(false)
    const { context } = createMockContext({
      headers: { authorization: 'Bearer stale_admin_jwt' },
      method: 'PUT',
      routePath: '/api/v1/roles/:roleId',
    })

    await expect(guard.canActivate(context)).rejects.toThrow(new ForbiddenException('Error.Forbidden'))
    expect(sharedUserRepository.canAccessRoute.mock.calls[0]).toEqual([
      validPayload.userId,
      '/api/v1/roles/:roleId',
      HTTPMethod.PUT,
    ])
  })

  it('checks the actual HTTP method (e.g. HEAD does not inherit GET permission)', async () => {
    mockMetadata()
    tokenService.verifyAccessToken.mockResolvedValue(validPayload)
    sharedUserRepository.canAccessRoute.mockResolvedValue(false)
    const { context } = createMockContext({
      headers: { authorization: 'Bearer valid_token' },
      method: 'HEAD',
      routePath: '/api/v1/roles',
    })

    await expect(guard.canActivate(context)).rejects.toThrow(ForbiddenException)
    expect(sharedUserRepository.canAccessRoute.mock.calls[0]).toEqual([
      validPayload.userId,
      '/api/v1/roles',
      HTTPMethod.HEAD,
    ])
  })

  it('throws ForbiddenException without querying DB when route path is missing or method is unsupported', async () => {
    mockMetadata()
    tokenService.verifyAccessToken.mockResolvedValue(validPayload)

    const { context: noRouteCtx } = createMockContext({
      headers: { authorization: 'Bearer valid_token' },
      routePath: null,
    })
    await expect(guard.canActivate(noRouteCtx)).rejects.toThrow(ForbiddenException)

    const { context: badMethodCtx } = createMockContext({
      headers: { authorization: 'Bearer valid_token' },
      method: 'TRACE',
    })
    await expect(guard.canActivate(badMethodCtx)).rejects.toThrow(ForbiddenException)
    expect(sharedUserRepository.canAccessRoute.mock.calls.length).toBe(0)
  })

  it('propagates database errors instead of masking them as UnauthorizedException', async () => {
    mockMetadata()
    tokenService.verifyAccessToken.mockResolvedValue(validPayload)
    const dbError = new Error('Database connection lost')
    sharedUserRepository.canAccessRoute.mockRejectedValue(dbError)
    const { context } = createMockContext({
      headers: { authorization: 'Bearer valid_token' },
      method: 'GET',
      routePath: '/api/v1/roles',
    })

    await expect(guard.canActivate(context)).rejects.toThrow(dbError)
  })
})
