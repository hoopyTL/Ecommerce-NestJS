import { IncomingMessage, ServerResponse } from 'node:http'
import { Options, StdSerializedResults } from 'pino-http'
import { EnvConfig, envConfig } from './env.config'
import { resolveRequestId } from '../logger/request-context'

export const LOG_REDACT_CENSOR = '[REDACTED]'

const SENSITIVE_LOG_FIELDS = [
  'password',
  'oldPassword',
  'newPassword',
  'confirmPassword',
  'refreshToken',
  'accessToken',
  'token',
  'otp',
  'code',
  'totpCode',
  'totpSecret',
] as const

export const LOG_REDACT_PATHS: string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  ...SENSITIVE_LOG_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`]),
]

export interface BuildPinoHttpOptionsInput {
  nodeEnv?: EnvConfig['NODE_ENV']
  logLevel?: EnvConfig['LOG_LEVEL']
  apiPrefix?: string
}

type SerializedReqWithExpressIp = StdSerializedResults['req'] & {
  raw?: IncomingMessage & { ip?: string }
}

export function buildPinoHttpOptions(input?: BuildPinoHttpOptionsInput): Options<IncomingMessage, ServerResponse> {
  const nodeEnv = input?.nodeEnv ?? envConfig.NODE_ENV
  const apiPrefix = input?.apiPrefix ?? envConfig.API_PREFIX
  const configuredLogLevel = input && 'logLevel' in input ? input.logLevel : envConfig.LOG_LEVEL

  const isTest = nodeEnv === 'test'
  const isDevelopment = nodeEnv === 'development'
  const level = isTest ? 'silent' : (configuredLogLevel ?? (isDevelopment ? 'debug' : 'info'))

  const normalizedPrefix = apiPrefix.replace(/^\/+|\/+$/g, '')
  const healthPaths = new Set(['/health', ...(normalizedPrefix ? [`/${normalizedPrefix}/health`] : [])])

  return {
    level,
    ...(isTest ? { enabled: false } : {}),
    quietReqLogger: true,
    genReqId: (req, res) => resolveRequestId(req, res),
    redact: {
      paths: LOG_REDACT_PATHS,
      censor: LOG_REDACT_CENSOR,
    },
    customLogLevel: (_req, res, err) => {
      if (err || res.statusCode >= 500) {
        return 'error'
      }
      if (res.statusCode >= 400) {
        return 'warn'
      }
      return 'info'
    },
    autoLogging: {
      ignore: (req) => {
        const urlPath = (req.url ?? '').split('?')[0]
        return req.method === 'GET' && healthPaths.has(urlPath)
      },
    },
    serializers: {
      req: (req: SerializedReqWithExpressIp) => ({
        id: req.id,
        method: req.method,
        url: req.url,
        ip: req.raw?.ip ?? req.remoteAddress,
      }),
      res: (res: StdSerializedResults['res']) => ({
        statusCode: res.statusCode,
      }),
    },
    ...(isDevelopment
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              singleLine: true,
              translateTime: 'SYS:yyyy-mm-dd HH:MM:ss.l',
              ignore: 'pid,hostname',
            },
          },
        }
      : {}),
  }
}
