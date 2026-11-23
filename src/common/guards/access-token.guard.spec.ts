import { ExecutionContext, UnauthorizedException } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { REQUEST_USER_KEY } from 'src/shared/constants/auth.constant'
import { TokenService } from 'src/shared/services/token.service'
import { AccessTokenGuard } from './access-token.guard'

describe('AccessTokenGuard', () => {
  let guard: AccessTokenGuard
  let reflector: jest.Mocked<Reflector>
  let tokenService: jest.Mocked<TokenService>

  const createMockContext = (headers: Record<string, string | undefined> = {}) => {
    const request: Record<string, unknown> = { headers }
    const context = {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext

    return { context, request }
  }

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn(),
    } as unknown as jest.Mocked<Reflector>

    tokenService = {
      verifyAccessToken: jest.fn(),
    } as unknown as jest.Mocked<TokenService>

    guard = new AccessTokenGuard(reflector, tokenService)
  })

  it('should allow access when route is marked as @IsPublic()', async () => {
    reflector.getAllAndOverride.mockReturnValue(true)
    const { context } = createMockContext()

    const result = await guard.canActivate(context)

    expect(result).toBe(true)
    expect(tokenService.verifyAccessToken.mock.calls.length).toBe(0)
  })

  it('should throw UnauthorizedException when Authorization header is missing', async () => {
    reflector.getAllAndOverride.mockReturnValue(false)
    const { context } = createMockContext()

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException)
  })

  it('should throw UnauthorizedException when access token is invalid', async () => {
    reflector.getAllAndOverride.mockReturnValue(false)
    tokenService.verifyAccessToken.mockRejectedValue(new Error('invalid token'))
    const { context } = createMockContext({ authorization: 'Bearer invalid_token' })

    await expect(guard.canActivate(context)).rejects.toThrow(UnauthorizedException)
  })

  it('should attach decoded user payload to request and allow access on valid token', async () => {
    const payload = {
      userId: 1,
      deviceId: 10,
      roleId: 2,
      roleName: 'CLIENT',
      uuid: 'uuid-1',
      iat: 1000,
      exp: 2000,
    }
    reflector.getAllAndOverride.mockReturnValue(false)
    tokenService.verifyAccessToken.mockResolvedValue(payload)
    const { context, request } = createMockContext({ authorization: 'Bearer valid_token' })

    const result = await guard.canActivate(context)

    expect(result).toBe(true)
    expect(request[REQUEST_USER_KEY]).toEqual(payload)
    expect(tokenService.verifyAccessToken.mock.calls[0][0]).toBe('valid_token')
  })
})
