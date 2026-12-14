import { Injectable } from '@nestjs/common'
import { ThrottlerGuard } from '@nestjs/throttler'

export function normalizeClientIp(rawIp: unknown): string {
  if (typeof rawIp !== 'string') {
    return 'unknown'
  }

  const trimmed = rawIp.trim()
  if (trimmed.length === 0) {
    return 'unknown'
  }

  return trimmed.replace(/^::ffff:/i, '')
}

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, any>): Promise<string> {
    const ip =
      typeof req.ip === 'string' && req.ip.trim().length > 0
        ? req.ip
        : (req.socket as { remoteAddress?: unknown } | undefined)?.remoteAddress

    return Promise.resolve(normalizeClientIp(ip))
  }
}
