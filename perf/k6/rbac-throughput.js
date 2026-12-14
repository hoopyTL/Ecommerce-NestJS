import { check } from 'k6'
import { SharedArray } from 'k6/data'
import exec from 'k6/execution'
import http from 'k6/http'
import { Counter } from 'k6/metrics'
import { getRfc5737Ip } from './lib/ip-pool.js'

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3000/api/v1'
const RATE = Number(__ENV.K6_RATE || 150)
const WARMUP_DURATION = __ENV.K6_WARMUP || '5s'
const STEADY_DURATION = __ENV.K6_DURATION || '20s'
const PRE_ALLOCATED_VUS = Number(__ENV.K6_VUS || Math.max(40, Math.ceil(RATE * 0.4)))
const MAX_VUS = Number(__ENV.K6_MAX_VUS || Math.max(150, RATE * 2))

const rbacBuyers = new SharedArray('rbacBuyers', () => {
  const data = JSON.parse(open('../.runtime/rbac-fixtures.json'))
  return data.buyers
})

const status401Counter = new Counter('rbac_401_unauthorized')
const status403Counter = new Counter('rbac_403_forbidden')
const status429Counter = new Counter('rbac_429_throttled')
const status5xxCounter = new Counter('rbac_5xx_error')

export const options = {
  scenarios: {
    warmup: {
      executor: 'constant-arrival-rate',
      rate: Math.min(RATE, 60),
      timeUnit: '1s',
      duration: WARMUP_DURATION,
      preAllocatedVUs: Math.min(PRE_ALLOCATED_VUS, 40),
      maxVUs: Math.min(MAX_VUS, 100),
      tags: { phase: 'warmup' },
    },
    steady: {
      executor: 'constant-arrival-rate',
      startTime: WARMUP_DURATION,
      rate: RATE,
      timeUnit: '1s',
      duration: STEADY_DURATION,
      preAllocatedVUs: PRE_ALLOCATED_VUS,
      maxVUs: MAX_VUS,
      tags: { phase: 'steady' },
    },
  },
  thresholds: {
    dropped_iterations: ['count==0'],
    http_req_failed: ['rate==0'],
    rbac_401_unauthorized: ['count==0'],
    rbac_403_forbidden: ['count==0'],
    rbac_429_throttled: ['count==0'],
    rbac_5xx_error: ['count==0'],
  },
}

export default function () {
  const idx = exec.scenario.iterationInTest
  const buyer = rbacBuyers[idx % rbacBuyers.length]
  // Rotate across 750 RFC 5737 IPs to keep every IP well below 100 req/60s AppThrottlerGuard limit
  const clientIp = getRfc5737Ip(idx)

  const res = http.get(`${BASE_URL}/orders?page=1&limit=1`, {
    headers: {
      Authorization: `Bearer ${buyer.token}`,
      'X-Forwarded-For': clientIp,
    },
    tags: { endpoint: 'protected_orders_list' },
  })

  if (res.status === 401) status401Counter.add(1)
  if (res.status === 403) status403Counter.add(1)
  if (res.status === 429) status429Counter.add(1)
  if (res.status >= 500) status5xxCounter.add(1)

  check(res, {
    'status is 200': (r) => r.status === 200,
    'has X-Request-Id header': (r) => Boolean(r.headers['X-Request-Id']),
  })
}
