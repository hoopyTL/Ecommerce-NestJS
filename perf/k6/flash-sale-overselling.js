import { check } from 'k6'
import { SharedArray } from 'k6/data'
import exec from 'k6/execution'
import http from 'k6/http'
import { Counter } from 'k6/metrics'

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3000/api/v1'
const RATE = Number(__ENV.K6_RATE || 100)
const EXPECTED_STOCK = Number(__ENV.K6_STOCK || 50)

const flashBuyers = new SharedArray('flashBuyers', () => {
  const data = JSON.parse(open('../.runtime/flash-sale-fixtures.json'))
  return data.buyers
})

const TOTAL_BUYERS = flashBuyers.length
const EXPECTED_OUT_OF_STOCK = TOTAL_BUYERS - EXPECTED_STOCK
const DURATION_MS = Math.ceil((TOTAL_BUYERS / RATE) * 1000) + 150

// Both 201 (order created) and 400 (Error.OutOfStockSKU) are valid deterministic outcomes
http.setResponseCallback(http.expectedStatuses(201, 400))

const success201Counter = new Counter('checkout_201_success')
const outOfStock400Counter = new Counter('checkout_400_out_of_stock')
const throttled429Counter = new Counter('checkout_429_throttled')
const error5xxCounter = new Counter('checkout_5xx_error')
const unexpectedCounter = new Counter('checkout_unexpected_status')

export const options = {
  scenarios: {
    flash_sale: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: `${DURATION_MS}ms`,
      preAllocatedVUs: Math.min(200, Math.max(80, RATE)),
      maxVUs: 250,
    },
  },
  thresholds: {
    dropped_iterations: ['count==0'],
    checkout_201_success: [`count==${EXPECTED_STOCK}`],
    checkout_400_out_of_stock: [`count==${EXPECTED_OUT_OF_STOCK}`],
    checkout_429_throttled: ['count==0'],
    checkout_5xx_error: ['count==0'],
    checkout_unexpected_status: ['count==0'],
  },
}

export default function () {
  const idx = exec.scenario.iterationInTest
  if (idx >= TOTAL_BUYERS) {
    return
  }

  const buyer = flashBuyers[idx]
  const payload = JSON.stringify([
    {
      shopId: buyer.shopId,
      receiver: {
        name: `Flash Buyer ${idx + 1}`,
        phone: '0913000111',
        address: '100 Benchmark Street, District 1, Ho Chi Minh City',
      },
      cartItemIds: [buyer.cartItemId],
    },
  ])

  const res = http.post(`${BASE_URL}/orders`, payload, {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${buyer.token}`,
      'X-Forwarded-For': buyer.ip,
    },
    tags: { endpoint: 'flash_sale_checkout' },
  })

  if (res.status === 201) {
    success201Counter.add(1)
  } else if (res.status === 400) {
    let message = ''
    try {
      message = JSON.parse(res.body).message || ''
    } catch {
      message = ''
    }
    if (message === 'Error.OutOfStockSKU') {
      outOfStock400Counter.add(1)
    } else {
      unexpectedCounter.add(1)
    }
  } else if (res.status === 429) {
    throttled429Counter.add(1)
  } else if (res.status >= 500) {
    error5xxCounter.add(1)
  } else {
    unexpectedCounter.add(1)
  }

  check(res, {
    'valid flash-sale outcome (201 or 400 OutOfStockSKU)': (r) => r.status === 201 || r.status === 400,
    'no 5xx server error': (r) => r.status < 500,
  })
}
