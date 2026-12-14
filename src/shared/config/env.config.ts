import { config } from 'dotenv'
import { z } from 'zod'

config()

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  APP_NAME: z.string().min(1).default('Ecommerce API NestJS'),
  API_PREFIX: z.string().min(1).default('api/v1'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),
  CORS_ORIGINS: z.string().trim().optional().default(''),
  LOG_LEVEL: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
  ),
  DATABASE_URL: z.string().url({ message: 'DATABASE_URL must be a valid connection URL' }),

  // Seed Admin Account
  ADMIN_NAME: z.string().min(1).default('Admin'),
  ADMIN_EMAIL: z.string().email().default('admin@ecommerce.local'),
  ADMIN_PASSWORD: z.string().min(6).default('Admin@123456'),
  ADMIN_PHONE_NUMBER: z.string().min(9).default('0900000000'),

  // OTP & Email (Resend)
  OTP_EXPIRES_IN: z.string().min(1).default('5m'),
  RESEND_API_KEY: z.string().optional().default(''),
  RESEND_FROM_EMAIL: z.string().min(1).default('Ecommerce API <onboarding@resend.dev>'),

  // JWT Authentication
  ACCESS_TOKEN_SECRET: z.string().min(16),
  ACCESS_TOKEN_EXPIRES_IN: z.string().min(1).default('15m'),
  REFRESH_TOKEN_SECRET: z.string().min(16),
  REFRESH_TOKEN_EXPIRES_IN: z.string().min(1).default('7d'),

  // Google OAuth 2.0
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_REDIRECT_URI: z.string().url().default('http://localhost:3000/api/v1/auth/google/callback'),
  GOOGLE_CLIENT_REDIRECT_URI: z.string().url().default('http://localhost:3300/oauth-google-callback'),

  // Media Static Serving
  PREFIX_STATIC_ENDPOINT: z.string().url().default('http://localhost:3000/api/v1/media/static'),

  // AWS S3 (optional; falls back to local disk when empty)
  S3_BUCKET_NAME: z.string().optional().default(''),
  S3_REGION: z.string().optional().default(''),
  S3_ACCESS_KEY: z.string().optional().default(''),
  S3_SECRET_KEY: z.string().optional().default(''),

  // Redis & BullMQ (optional; empty string disables delayed queue gracefully)
  REDIS_URL: z
    .string()
    .trim()
    .optional()
    .default('')
    .refine((val) => val === '' || val.startsWith('redis://') || val.startsWith('rediss://'), {
      message: 'REDIS_URL must start with redis:// or rediss://',
    }),

  // Payment Webhook (SePay)
  PAYMENT_API_KEY: z
    .string()
    .trim()
    .optional()
    .default('')
    .refine((val) => val === '' || val.length >= 16, {
      message: 'PAYMENT_API_KEY must be at least 16 characters when configured',
    }),
  PAYMENT_CODE_PREFIX: z
    .string()
    .trim()
    .min(1)
    .max(10)
    .regex(/^[A-Za-z0-9]+$/, { message: 'PAYMENT_CODE_PREFIX must be alphanumeric' })
    .default('DH'),
  PAYMENT_EXPIRE_MS: z.coerce.number().int().positive().default(900_000),
})

export type EnvConfig = z.infer<typeof envSchema>

export function parseCorsOrigins(raw: string): true | string[] {
  const origins = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0)

  if (origins.length === 0 || origins.includes('*')) {
    return true
  }

  return origins
}

const parsedEnv = envSchema.safeParse(process.env)

if (!parsedEnv.success) {
  console.error('Invalid environment variables:', parsedEnv.error.flatten().fieldErrors)
  process.exit(1)
}

export const envConfig: EnvConfig = parsedEnv.data
