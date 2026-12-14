import { Reflector } from '@nestjs/core'
import { ThrottlerStorage } from '@nestjs/throttler'
import { AppThrottlerGuard, normalizeClientIp } from './app-throttler.guard'

class TestableAppThrottlerGuard extends AppThrottlerGuard {
  public callGetTracker(req: Record<string, any>): Promise<string> {
    return this.getTracker(req)
  }
}

describe('AppThrottlerGuard', () => {
  let guard: TestableAppThrottlerGuard

  beforeEach(() => {
    const mockStorage: ThrottlerStorage = {
      increment: jest.fn(),
    }
    guard = new TestableAppThrottlerGuard(
      {
        throttlers: [{ name: 'default', ttl: 60_000, limit: 100 }],
      },
      mockStorage,
      new Reflector(),
    )
  })

  describe('normalizeClientIp', () => {
    it('strips ::ffff: prefix from IPv4-mapped IPv6 addresses case-insensitively', () => {
      expect(normalizeClientIp('::ffff:127.0.0.1')).toBe('127.0.0.1')
      expect(normalizeClientIp('::FFFF:203.0.113.42')).toBe('203.0.113.42')
      expect(normalizeClientIp('  ::ffff:10.0.0.5  ')).toBe('10.0.0.5')
    })

    it('preserves standard IPv4 and native IPv6 addresses', () => {
      expect(normalizeClientIp('198.51.100.10')).toBe('198.51.100.10')
      expect(normalizeClientIp('::1')).toBe('::1')
      expect(normalizeClientIp('2001:db8::1')).toBe('2001:db8::1')
    })

    it('returns unknown when IP is missing, blank, or non-string', () => {
      expect(normalizeClientIp(undefined)).toBe('unknown')
      expect(normalizeClientIp(null)).toBe('unknown')
      expect(normalizeClientIp('')).toBe('unknown')
      expect(normalizeClientIp('   ')).toBe('unknown')
      expect(normalizeClientIp(12345)).toBe('unknown')
    })
  })

  describe('getTracker', () => {
    it('returns normalized req.ip when available', async () => {
      await expect(guard.callGetTracker({ ip: '::ffff:192.168.1.25' })).resolves.toBe('192.168.1.25')
      await expect(guard.callGetTracker({ ip: '203.0.113.7' })).resolves.toBe('203.0.113.7')
    })

    it('falls back to req.socket.remoteAddress when req.ip is absent or blank', async () => {
      await expect(
        guard.callGetTracker({
          ip: '   ',
          socket: { remoteAddress: '::ffff:10.20.30.40' },
        }),
      ).resolves.toBe('10.20.30.40')
    })

    it('returns unknown when neither req.ip nor req.socket.remoteAddress exists', async () => {
      await expect(guard.callGetTracker({})).resolves.toBe('unknown')
    })
  })
})
