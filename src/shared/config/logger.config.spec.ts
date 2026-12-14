import { IncomingMessage, ServerResponse } from 'node:http'
import { Writable } from 'node:stream'
import pino from 'pino'
import { buildPinoHttpOptions, LOG_REDACT_CENSOR, LOG_REDACT_PATHS } from 'src/shared/config/logger.config'
import {
  getCurrentRequestId,
  MAX_REQUEST_ID_LENGTH,
  normalizeRequestId,
  REQUEST_ID_HEADER,
  resolveRequestId,
  runWithRequestId,
} from 'src/shared/logger/request-context'

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

describe('logger.config & request-context', () => {
  describe('buildPinoHttpOptions', () => {
    it('disables logging and omits pino-pretty transport in test environment', () => {
      const options = buildPinoHttpOptions({ nodeEnv: 'test', logLevel: 'debug' })

      expect(options.level).toBe('silent')
      expect(options.enabled).toBe(false)
      expect(options.transport).toBeUndefined()
      expect(options.quietReqLogger).toBe(true)
    })

    it('uses debug level by default and enables single-line pino-pretty transport in development', () => {
      const options = buildPinoHttpOptions({ nodeEnv: 'development', logLevel: undefined })

      expect(options.level).toBe('debug')
      expect(options.enabled).toBeUndefined()
      expect(options.transport).toMatchObject({
        target: 'pino-pretty',
        options: {
          singleLine: true,
        },
      })
    })

    it('uses info level by default and omits transport (raw JSON to stdout) in production', () => {
      const options = buildPinoHttpOptions({ nodeEnv: 'production', logLevel: undefined })

      expect(options.level).toBe('info')
      expect(options.enabled).toBeUndefined()
      expect(options.transport).toBeUndefined()
    })

    it('respects explicit LOG_LEVEL override in development and production', () => {
      expect(buildPinoHttpOptions({ nodeEnv: 'development', logLevel: 'warn' }).level).toBe('warn')
      expect(buildPinoHttpOptions({ nodeEnv: 'production', logLevel: 'debug' }).level).toBe('debug')
    })

    it('maps HTTP response status codes to error, warn, and info log levels', () => {
      const options = buildPinoHttpOptions({ nodeEnv: 'production' })
      const req = {} as IncomingMessage

      expect(options.customLogLevel?.(req, { statusCode: 200 } as ServerResponse)).toBe('info')
      expect(options.customLogLevel?.(req, { statusCode: 404 } as ServerResponse)).toBe('warn')
      expect(options.customLogLevel?.(req, { statusCode: 429 } as ServerResponse)).toBe('warn')
      expect(options.customLogLevel?.(req, { statusCode: 500 } as ServerResponse)).toBe('error')
      expect(options.customLogLevel?.(req, { statusCode: 200 } as ServerResponse, new Error('boom'))).toBe('error')
    })

    it('ignores noisy GET health check logs while keeping other routes logged', () => {
      const options = buildPinoHttpOptions({ nodeEnv: 'production', apiPrefix: 'api/v1' })
      const autoLogging = options.autoLogging as { ignore: (req: IncomingMessage) => boolean }

      expect(autoLogging.ignore({ method: 'GET', url: '/api/v1/health' } as IncomingMessage)).toBe(true)
      expect(autoLogging.ignore({ method: 'GET', url: '/api/v1/health?probe=1' } as IncomingMessage)).toBe(true)
      expect(autoLogging.ignore({ method: 'GET', url: '/health' } as IncomingMessage)).toBe(true)
      expect(autoLogging.ignore({ method: 'POST', url: '/api/v1/health' } as IncomingMessage)).toBe(false)
      expect(autoLogging.ignore({ method: 'GET', url: '/api/v1/orders' } as IncomingMessage)).toBe(false)
    })

    it('serializes req concisely (id, method, url, ip) and res (statusCode)', () => {
      const options = buildPinoHttpOptions({ nodeEnv: 'production' })
      const reqSerializer = options.serializers?.req as (req: unknown) => Record<string, unknown>
      const resSerializer = options.serializers?.res as (res: unknown) => Record<string, unknown>

      expect(
        reqSerializer({
          id: 'req-1',
          method: 'POST',
          url: '/api/v1/orders',
          remoteAddress: '127.0.0.1',
          raw: { ip: '203.0.113.10' },
          headers: { authorization: 'Bearer should-not-appear' },
        }),
      ).toEqual({
        id: 'req-1',
        method: 'POST',
        url: '/api/v1/orders',
        ip: '203.0.113.10',
      })

      expect(
        reqSerializer({
          id: 'req-2',
          method: 'GET',
          url: '/api/v1/products',
          remoteAddress: '127.0.0.1',
        }),
      ).toEqual({
        id: 'req-2',
        method: 'GET',
        url: '/api/v1/products',
        ip: '127.0.0.1',
      })

      expect(resSerializer({ statusCode: 201, headers: { 'set-cookie': 'a=b' } })).toEqual({
        statusCode: 201,
      })
    })

    it('redacts sensitive headers and direct/nested secret fields with [REDACTED]', () => {
      const lines: string[] = []
      const stream = new Writable({
        write(chunk: Buffer | string, _encoding, callback) {
          lines.push(chunk.toString())
          callback()
        },
      })

      const logger = pino(
        {
          level: 'debug',
          redact: {
            paths: LOG_REDACT_PATHS,
            censor: LOG_REDACT_CENSOR,
          },
        },
        stream,
      )

      logger.info(
        {
          password: 'top-secret-password',
          token: 'raw-token',
          otp: '123456',
          code: '654321',
          totpSecret: 'BASE32SECRET',
          req: {
            headers: {
              authorization: 'Bearer jwt-secret',
              cookie: 'session=abc',
              'x-api-key': 'Apikey webhook-secret',
              accept: 'application/json',
            },
          },
          res: {
            headers: {
              'set-cookie': ['sid=xyz; HttpOnly'],
            },
          },
          body: {
            oldPassword: 'old',
            newPassword: 'new',
            confirmPassword: 'new',
            totpCode: '999888',
          },
          payload: {
            auth: {
              refreshToken: 'refresh-secret',
              accessToken: 'access-secret',
              code: '777666',
            },
          },
          safeField: 'visible',
        },
        'redaction check',
      )

      expect(lines).toHaveLength(1)
      const parsed = JSON.parse(lines[0]) as {
        password: string
        token: string
        otp: string
        code: string
        totpSecret: string
        req: { headers: Record<string, string> }
        res: { headers: Record<string, string> }
        body: {
          oldPassword: string
          newPassword: string
          confirmPassword: string
          totpCode: string
        }
        payload: {
          auth: {
            refreshToken: string
            accessToken: string
            code: string
          }
        }
        safeField: string
      }

      expect(parsed.password).toBe(LOG_REDACT_CENSOR)
      expect(parsed.token).toBe(LOG_REDACT_CENSOR)
      expect(parsed.otp).toBe(LOG_REDACT_CENSOR)
      expect(parsed.code).toBe(LOG_REDACT_CENSOR)
      expect(parsed.totpSecret).toBe(LOG_REDACT_CENSOR)
      expect(parsed.req.headers.authorization).toBe(LOG_REDACT_CENSOR)
      expect(parsed.req.headers.cookie).toBe(LOG_REDACT_CENSOR)
      expect(parsed.req.headers['x-api-key']).toBe(LOG_REDACT_CENSOR)
      expect(parsed.req.headers.accept).toBe('application/json')
      expect(parsed.res.headers['set-cookie']).toBe(LOG_REDACT_CENSOR)
      expect(parsed.body.oldPassword).toBe(LOG_REDACT_CENSOR)
      expect(parsed.body.newPassword).toBe(LOG_REDACT_CENSOR)
      expect(parsed.body.confirmPassword).toBe(LOG_REDACT_CENSOR)
      expect(parsed.body.totpCode).toBe(LOG_REDACT_CENSOR)
      expect(parsed.payload.auth.refreshToken).toBe(LOG_REDACT_CENSOR)
      expect(parsed.payload.auth.accessToken).toBe(LOG_REDACT_CENSOR)
      expect(parsed.payload.auth.code).toBe(LOG_REDACT_CENSOR)
      expect(parsed.safeField).toBe('visible')
    })
  })

  describe('request-context & resolveRequestId', () => {
    it('normalizes valid headers, trims whitespace, caps length at 128, and rejects control characters', () => {
      expect(normalizeRequestId('  req-abc-123  ')).toBe('req-abc-123')
      expect(normalizeRequestId(['first-id', 'second-id'])).toBe('first-id')
      expect(normalizeRequestId('   ')).toBeUndefined()
      expect(normalizeRequestId(undefined)).toBeUndefined()
      expect(normalizeRequestId('bad\r\nInjected: 1')).toBeUndefined()

      const overlong = 'x'.repeat(MAX_REQUEST_ID_LENGTH + 50)
      expect(normalizeRequestId(overlong)).toHaveLength(MAX_REQUEST_ID_LENGTH)
    })

    it('generates UUID when header is missing and sets X-Request-Id response header', () => {
      const setHeader = jest.fn()
      const req = { headers: {} } as IncomingMessage & { id?: unknown }
      const res = { headersSent: false, setHeader } as unknown as ServerResponse

      const requestId = resolveRequestId(req, res)

      expect(requestId).toMatch(UUID_V4_REGEX)
      expect(req.id).toBe(requestId)
      expect(setHeader).toHaveBeenCalledWith(REQUEST_ID_HEADER, requestId)
    })

    it('preserves incoming x-request-id and stays idempotent when called twice', () => {
      const setHeader = jest.fn()
      const req = { headers: { 'x-request-id': '  trace-client-42  ' } } as unknown as IncomingMessage & {
        id?: unknown
      }
      const res = { headersSent: false, setHeader } as unknown as ServerResponse

      const first = resolveRequestId(req, res)
      const second = resolveRequestId(req, res)

      expect(first).toBe('trace-client-42')
      expect(second).toBe('trace-client-42')
      expect(setHeader).toHaveBeenCalledWith(REQUEST_ID_HEADER, 'trace-client-42')
    })

    it('propagates requestId through AsyncLocalStorage across async boundaries', async () => {
      expect(getCurrentRequestId()).toBeUndefined()

      const observed = await runWithRequestId('req-als-99', async () => {
        await Promise.resolve()
        return getCurrentRequestId()
      })

      expect(observed).toBe('req-als-99')
      expect(getCurrentRequestId()).toBeUndefined()
    })
  })
})
