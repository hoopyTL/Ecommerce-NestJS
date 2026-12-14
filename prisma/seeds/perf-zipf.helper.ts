export const DEFAULT_PERF_PRNG_SEED = 20261214

// Calibrated Zipf exponents s for P(i) ~ i^(-s) so Top-2 entities capture ~40.0% of total volume:
//   sellers    (N=10): s = 0.6801 -> Top-2 share = 40.00%
//   categories (N=16): s = 0.8910 -> Top-2 share = 40.00%
//   brands     (N=20): s = 0.9599 -> Top-2 share = 40.00%
export const PERF_ZIPF_EXPONENTS = {
  sellers: 0.6801,
  categories: 0.891,
  brands: 0.9599,
} as const

export const PERF_SEARCH_KEYWORDS_EN = [
  'Titanium',
  'Wireless',
  'Ultra',
  'Studio',
  'Acoustic',
  'Carbon',
  'Aero',
  'ProMax',
  'Compact',
  'Ergonomic',
  'Ceramic',
  'Quantum',
] as const

export const PERF_SEARCH_KEYWORDS_VI = [
  'Titan',
  'Khong day',
  'Chong on',
  'Sieu mong',
  'Chinh hang',
  'Cong thai hoc',
  'Chong nuoc',
  'Cao cap',
  'Thoang khi',
  'Pin trau',
  'Sac nhanh',
  'Toi gian',
] as const

const PRODUCT_NOUNS_EN = [
  'Smartphone',
  'Ultrabook',
  'Headphones',
  'Smartwatch',
  'Sneakers',
  'Backpack',
  'Keyboard',
  'Mouse',
  'Speaker',
  'Jacket',
] as const

const PRODUCT_NOUNS_VI = [
  'Dien thoai',
  'Laptop',
  'Tai nghe',
  'Dong ho',
  'Giay the thao',
  'Balo',
  'Ban phim',
  'Chuot',
  'Loa',
  'Ao khoac',
] as const

export function createMulberry32(seed: number = DEFAULT_PERF_PRNG_SEED): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function computeZipfTopKShare(size: number, k: number, exponent: number): number {
  if (!Number.isInteger(size) || size < 1) {
    throw new Error(`Invalid Zipf size: ${size}`)
  }
  if (!Number.isInteger(k) || k < 1 || k > size) {
    throw new Error(`Invalid Zipf k=${k} for size=${size}`)
  }

  let topSum = 0
  let totalSum = 0
  for (let rank = 1; rank <= size; rank += 1) {
    const w = Math.pow(rank, -exponent)
    totalSum += w
    if (rank <= k) {
      topSum += w
    }
  }
  return topSum / totalSum
}

export function solveZipfExponentForTopKShare(size: number, k: number, targetShare: number): number {
  const minShare = k / size
  if (targetShare <= minShare || targetShare >= 1) {
    throw new Error(`targetShare (${targetShare}) must be strictly between k/size (${minShare}) and 1`)
  }

  let low = 0
  let high = 6
  for (let i = 0; i < 60; i += 1) {
    const mid = (low + high) / 2
    const share = computeZipfTopKShare(size, k, mid)
    if (share < targetShare) {
      low = mid
    } else {
      high = mid
    }
  }
  return (low + high) / 2
}

export function buildZipfCdf(size: number, exponent: number): number[] {
  if (!Number.isInteger(size) || size < 1) {
    throw new Error(`Invalid Zipf size: ${size}`)
  }

  const weights = new Array<number>(size)
  let total = 0
  for (let i = 0; i < size; i += 1) {
    const w = Math.pow(i + 1, -exponent)
    weights[i] = w
    total += w
  }

  const cdf = new Array<number>(size)
  let running = 0
  for (let i = 0; i < size; i += 1) {
    running += weights[i] / total
    cdf[i] = i === size - 1 ? 1 : running
  }
  return cdf
}

export function sampleZipfIndex(cdf: readonly number[], rng: () => number): number {
  const u = rng()
  let low = 0
  let high = cdf.length - 1
  while (low < high) {
    const mid = (low + high) >>> 1
    if (u <= cdf[mid]) {
      high = mid
    } else {
      low = mid + 1
    }
  }
  return low
}

export interface GeneratedPerfPricePair {
  basePrice: number
  virtualPrice: number
}

export function samplePerfPricePair(rng: () => number): GeneratedPerfPricePair {
  // Tiered e-commerce price distribution in VND (150k -> 45M)
  const bucket = rng()
  let rawBase: number
  if (bucket < 0.35) {
    rawBase = 150_000 + rng() * 850_000
  } else if (bucket < 0.72) {
    rawBase = 1_000_000 + rng() * 5_000_000
  } else if (bucket < 0.92) {
    rawBase = 6_000_000 + rng() * 14_000_000
  } else {
    rawBase = 20_000_000 + rng() * 25_000_000
  }

  const basePrice = Math.round(rawBase / 10_000) * 10_000
  const markupRatio = 1.05 + rng() * 0.2
  const virtualPrice = Math.max(basePrice, Math.round((basePrice * markupRatio) / 10_000) * 10_000)
  return { basePrice, virtualPrice }
}

export function samplePerfPublishTimestamps(
  nowMs: number,
  rng: () => number,
): { createdAt: Date; publishedAt: Date | null } {
  const MS_PER_DAY = 24 * 60 * 60 * 1000
  // Keep perf products strictly older than dev-seed (7..365 days in the past)
  const createdOffsetMs = (7 + rng() * 358) * MS_PER_DAY
  const createdAt = new Date(Math.floor(nowMs - createdOffsetMs))

  const roll = rng()
  if (roll < 0.9) {
    // 90% published in the past
    const pubOffsetMs = Math.max(7 * MS_PER_DAY, createdOffsetMs - rng() * 2 * MS_PER_DAY)
    return { createdAt, publishedAt: new Date(Math.floor(nowMs - pubOffsetMs)) }
  }
  if (roll < 0.95) {
    // 5% draft
    return { createdAt, publishedAt: null }
  }
  // 5% scheduled in the future
  const futureOffsetMs = (7 + rng() * 60) * MS_PER_DAY
  return { createdAt, publishedAt: new Date(Math.floor(nowMs + futureOffsetMs)) }
}

export function buildPerfProductCopy(
  index: number,
  rng: () => number,
): { name: string; enName: string; enDesc: string; viName: string; viDesc: string } {
  const kwEn = PERF_SEARCH_KEYWORDS_EN[Math.floor(rng() * PERF_SEARCH_KEYWORDS_EN.length)]
  const kwVi = PERF_SEARCH_KEYWORDS_VI[Math.floor(rng() * PERF_SEARCH_KEYWORDS_VI.length)]
  const nounIdx = Math.floor(rng() * PRODUCT_NOUNS_EN.length)
  const nounEn = PRODUCT_NOUNS_EN[nounIdx]
  const nounVi = PRODUCT_NOUNS_VI[nounIdx]
  const serial = String(index + 1).padStart(5, '0')

  const name = `Perf ${kwEn} ${nounEn} #${serial}`
  const enName = `${kwEn} ${nounEn} Edition #${serial}`
  const enDesc = `Benchmark catalog item #${serial} featuring ${kwEn.toLowerCase()} finish and verified specs.`
  const viName = `${nounVi} ${kwVi} Phien ban #${serial}`
  const viDesc = `San pham do hieu nang #${serial} thiet ke ${kwVi.toLowerCase()}, bao hanh chinh hang.`

  return { name, enName, enDesc, viName, viDesc }
}
