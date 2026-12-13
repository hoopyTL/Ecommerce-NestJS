import { CallHandler, ExecutionContext } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { firstValueFrom, of } from 'rxjs'
import { RESPONSE_MESSAGE_KEY } from '../decorators/response-message.decorator'
import { SKIP_TRANSFORM_KEY } from '../decorators/skip-transform.decorator'
import { ApiResponse, TransformInterceptor } from './transform.interceptor'

describe('TransformInterceptor', () => {
  let interceptor: TransformInterceptor<unknown>
  let reflector: jest.Mocked<Reflector>

  const createMockContext = (statusCode = 200): ExecutionContext =>
    ({
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: () => ({
        getResponse: () => ({ statusCode }),
      }),
    }) as unknown as ExecutionContext

  beforeEach(() => {
    reflector = {
      getAllAndOverride: jest.fn(),
    } as unknown as jest.Mocked<Reflector>
    interceptor = new TransformInterceptor(reflector)
  })

  it('wraps response in standard ApiResponse envelope when @SkipTransform() is not set', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) => {
      if (key === SKIP_TRANSFORM_KEY) return false
      if (key === RESPONSE_MESSAGE_KEY) return 'Payment detail fetched successfully'
      return undefined
    })

    const next: CallHandler = { handle: () => of({ id: 10 }) }
    const result = await firstValueFrom(interceptor.intercept(createMockContext(200), next))

    expect(result).toMatchObject({
      statusCode: 200,
      message: 'Payment detail fetched successfully',
      data: { id: 10 },
    })
    expect(typeof (result as ApiResponse<{ id: number }>).timestamp).toBe('string')
  })

  it('returns raw top-level JSON unwrapped when @SkipTransform() is set', async () => {
    reflector.getAllAndOverride.mockImplementation((key: string) => {
      if (key === SKIP_TRANSFORM_KEY) return true
      return undefined
    })

    const rawWebhookPayload = {
      success: true,
      status: 'PROCESSED',
      message: 'Payment processed successfully',
    }
    const next: CallHandler = { handle: () => of(rawWebhookPayload) }
    const result = await firstValueFrom(interceptor.intercept(createMockContext(200), next))

    expect(result).toEqual(rawWebhookPayload)
  })
})
