import { generateCancelPaymentJobId } from 'src/shared/constants/payment.constant'
import { parseRedisConnectionOptions } from './redis.config'

describe('Redis config & Payment queue constants (F4 Vong 1)', () => {
  describe('generateCancelPaymentJobId', () => {
    it('returns deterministic BullMQ v5 safe jobId without colons', () => {
      const jobId = generateCancelPaymentJobId(105)
      expect(jobId).toBe('paymentId-105')
      expect(jobId).not.toContain(':')
    })
  })

  describe('parseRedisConnectionOptions', () => {
    it('parses basic redis:// URL with default port 6379 and Worker-safe defaults', () => {
      expect(parseRedisConnectionOptions('redis://localhost')).toEqual({
        host: 'localhost',
        port: 6379,
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      })
    })

    it('parses rediss:// URL with encoded credentials, custom port, db index, and TLS', () => {
      expect(parseRedisConnectionOptions('rediss://user%40prod:p%40ss%3A123@redis.internal:6380/2')).toEqual({
        host: 'redis.internal',
        port: 6380,
        username: 'user@prod',
        password: 'p@ss:123',
        db: 2,
        tls: {},
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      })
    })

    it('applies enableOfflineQueue: false override for fail-fast Queue Producer connection', () => {
      expect(parseRedisConnectionOptions('redis://127.0.0.1:6379', { enableOfflineQueue: false })).toEqual({
        host: '127.0.0.1',
        port: 6379,
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
        enableOfflineQueue: false,
      })
    })

    it('rejects non-redis schemes, invalid db pathname, and malformed URLs', () => {
      expect(() => parseRedisConnectionOptions('http://localhost:6379')).toThrow()
      expect(() => parseRedisConnectionOptions('redis://localhost:6379/abc')).toThrow()
      expect(() => parseRedisConnectionOptions('redis://localhost:6379/-1')).toThrow()
      expect(() => parseRedisConnectionOptions('not-a-url')).toThrow()
    })
  })
})
