import { check } from 'k6'
import { SharedArray } from 'k6/data'
import exec from 'k6/execution'
import http from 'k6/http'
import { Counter, Trend } from 'k6/metrics'
import { getRfc5737Ip } from './lib/ip-pool.js'

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3000/api/v1'
const RATE = Number(__ENV.K6_RATE || 60)
const WARMUP_DURATION = __ENV.K6_WARMUP || '5s'
const STEADY_DURATION = __ENV.K6_DURATION || '20s'
const PRE_ALLOCATED_VUS = Number(__ENV.K6_VUS || Math.max(30, Math.ceil(RATE * 0.6)))
const MAX_VUS = Number(__ENV.K6_MAX_VUS || Math.max(150, RATE * 3))

const catalogFixture = new SharedArray('catalogFixture', () => {
  return [JSON.parse(open('../.runtime/catalog-fixtures.json'))]
})[0]

const latDefaultStorefront = new Trend('lat_default_storefront', true)
const latHotCategoryPrice = new Trend('lat_hot_category_price', true)
const latBrandPriceRange = new Trend('lat_brand_price_range', true)
const latMultilingualSearch = new Trend('lat_multilingual_search', true)
const latColdFilterPage5 = new Trend('lat_cold_filter_page5', true)
const throttled429Counter = new Counter('catalog_429_throttled')
const error5xxCounter = new Counter('catalog_5xx_error')

export const options = {
  scenarios: {
    warmup: {
      executor: 'constant-arrival-rate',
      rate: Math.min(RATE, 30),
      timeUnit: '1s',
      duration: WARMUP_DURATION,
      preAllocatedVUs: Math.min(PRE_ALLOCATED_VUS, 30),
      maxVUs: Math.min(MAX_VUS, 80),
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
    catalog_429_throttled: ['count==0'],
    catalog_5xx_error: ['count==0'],
  },
}

function pickQuery(idx) {
  const slot = idx % 20
  if (slot < 6) {
    // 30%: Default storefront page 1
    return {
      queryType: 'default_storefront',
      url: `${BASE_URL}/products?page=1&limit=20&orderBy=createdAt&sortBy=desc&lang=vi`,
      trend: latDefaultStorefront,
    }
  }
  if (slot < 11) {
    // 25%: Hot Zipf category + sort by price
    const catId = catalogFixture.hotCategoryIds[idx % catalogFixture.hotCategoryIds.length]
    return {
      queryType: 'hot_category_price',
      url: `${BASE_URL}/products?categories=${catId}&orderBy=price&sortBy=asc&page=1&limit=20&lang=vi`,
      trend: latHotCategoryPrice,
    }
  }
  if (slot < 15) {
    // 20%: Brand (hot/cold alternating) + price range + sort by price
    const pool = idx % 2 === 0 ? catalogFixture.hotBrandIds : catalogFixture.coldBrandIds
    const brandId = pool[idx % pool.length]
    return {
      queryType: 'brand_price_range',
      url: `${BASE_URL}/products?brandIds=${brandId}&minPrice=500000&maxPrice=15000000&orderBy=price&sortBy=asc&page=1&limit=20&lang=vi`,
      trend: latBrandPriceRange,
    }
  }
  if (slot < 18) {
    // 15%: Multilingual substring search (alternating EN/VI)
    const isVi = idx % 2 === 0
    const kwPool = isVi ? catalogFixture.keywordsVi : catalogFixture.keywordsEn
    const kw = encodeURIComponent(kwPool[idx % kwPool.length])
    return {
      queryType: 'multilingual_search',
      url: `${BASE_URL}/products?name=${kw}&page=1&limit=20&lang=${isVi ? 'vi' : 'en'}`,
      trend: latMultilingualSearch,
    }
  }
  // 10%: Cold brand deep page 5
  const coldBrandId = catalogFixture.coldBrandIds[idx % catalogFixture.coldBrandIds.length]
  return {
    queryType: 'cold_filter_page5',
    url: `${BASE_URL}/products?brandIds=${coldBrandId}&page=5&limit=20&lang=en`,
    trend: latColdFilterPage5,
  }
}

export default function () {
  const idx = exec.scenario.iterationInTest
  const { queryType, url, trend } = pickQuery(idx)
  const clientIp = getRfc5737Ip(idx)

  const res = http.get(url, {
    headers: { 'X-Forwarded-For': clientIp },
    tags: { query_type: queryType },
  })

  if (exec.scenario.name === 'steady') {
    trend.add(res.timings.duration)
  }
  if (res.status === 429) throttled429Counter.add(1)
  if (res.status >= 500) error5xxCounter.add(1)

  check(res, {
    'status is 200': (r) => r.status === 200,
  })
}
