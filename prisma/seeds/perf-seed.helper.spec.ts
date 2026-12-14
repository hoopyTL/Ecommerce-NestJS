import { PrismaClient } from '@prisma/client'
import {
  cleanPerfSeedData,
  DEFAULT_PERF_PRODUCT_COUNT,
  parsePerfSeedCliArgs,
  seedPerfDataset,
} from './perf-seed.helper'
import {
  buildPerfProductCopy,
  buildZipfCdf,
  computeZipfTopKShare,
  createMulberry32,
  DEFAULT_PERF_PRNG_SEED,
  PERF_ZIPF_EXPONENTS,
  samplePerfPricePair,
  samplePerfPublishTimestamps,
  sampleZipfIndex,
  solveZipfExponentForTopKShare,
} from './perf-zipf.helper'

describe('Perf Seed Zipf Distribution, Determinism & Safety Guards', () => {
  describe('Calibrated Zipf exponents & Top-2 share (~40%)', () => {
    it('solves exact exponents matching sellers (0.6801), categories (0.8910), and brands (0.9599)', () => {
      expect(solveZipfExponentForTopKShare(10, 2, 0.4)).toBeCloseTo(PERF_ZIPF_EXPONENTS.sellers, 3)
      expect(solveZipfExponentForTopKShare(16, 2, 0.4)).toBeCloseTo(PERF_ZIPF_EXPONENTS.categories, 3)
      expect(solveZipfExponentForTopKShare(20, 2, 0.4)).toBeCloseTo(PERF_ZIPF_EXPONENTS.brands, 3)

      expect(computeZipfTopKShare(10, 2, PERF_ZIPF_EXPONENTS.sellers)).toBeCloseTo(0.4, 3)
      expect(computeZipfTopKShare(16, 2, PERF_ZIPF_EXPONENTS.categories)).toBeCloseTo(0.4, 3)
      expect(computeZipfTopKShare(20, 2, PERF_ZIPF_EXPONENTS.brands)).toBeCloseTo(0.4, 3)
    })

    it('produces deterministic 50k samples with Top-2 share strictly within 38%-42% across all 3 dimensions', () => {
      const sampleCount = 50_000
      const rngA = createMulberry32(DEFAULT_PERF_PRNG_SEED)
      const rngB = createMulberry32(DEFAULT_PERF_PRNG_SEED)

      const sellerCdf = buildZipfCdf(10, PERF_ZIPF_EXPONENTS.sellers)
      const categoryCdf = buildZipfCdf(16, PERF_ZIPF_EXPONENTS.categories)
      const brandCdf = buildZipfCdf(20, PERF_ZIPF_EXPONENTS.brands)

      let sellerTop2 = 0
      let categoryTop2 = 0
      let brandTop2 = 0

      for (let i = 0; i < sampleCount; i += 1) {
        const sA = sampleZipfIndex(sellerCdf, rngA)
        const sB = sampleZipfIndex(sellerCdf, rngB)
        expect(sA).toBe(sB)
        if (sA < 2) sellerTop2 += 1

        const cA = sampleZipfIndex(categoryCdf, rngA)
        const cB = sampleZipfIndex(categoryCdf, rngB)
        expect(cA).toBe(cB)
        if (cA < 2) categoryTop2 += 1

        const bA = sampleZipfIndex(brandCdf, rngA)
        const bB = sampleZipfIndex(brandCdf, rngB)
        expect(bA).toBe(bB)
        if (bA < 2) brandTop2 += 1
      }

      const sellerShare = sellerTop2 / sampleCount
      const categoryShare = categoryTop2 / sampleCount
      const brandShare = brandTop2 / sampleCount

      expect(sellerShare).toBeGreaterThanOrEqual(0.38)
      expect(sellerShare).toBeLessThanOrEqual(0.42)
      expect(categoryShare).toBeGreaterThanOrEqual(0.38)
      expect(categoryShare).toBeLessThanOrEqual(0.42)
      expect(brandShare).toBeGreaterThanOrEqual(0.38)
      expect(brandShare).toBeLessThanOrEqual(0.42)
    })

    it('generates valid price invariants, publish timestamps, and bilingual copy', () => {
      const rng = createMulberry32(DEFAULT_PERF_PRNG_SEED)
      const nowMs = Date.UTC(2026, 11, 14, 12, 0, 0)
      let publishedCount = 0
      let draftCount = 0
      let scheduledCount = 0

      for (let i = 0; i < 1_000; i += 1) {
        const { basePrice, virtualPrice } = samplePerfPricePair(rng)
        expect(basePrice).toBeGreaterThan(0)
        expect(virtualPrice).toBeGreaterThanOrEqual(basePrice)

        const { createdAt, publishedAt } = samplePerfPublishTimestamps(nowMs, rng)
        expect(createdAt.getTime()).toBeLessThan(nowMs - 6 * 24 * 60 * 60 * 1000)
        if (publishedAt === null) {
          draftCount += 1
        } else if (publishedAt.getTime() <= nowMs) {
          publishedCount += 1
        } else {
          scheduledCount += 1
        }

        const copy = buildPerfProductCopy(i, rng)
        expect(copy.name).toContain(`#${String(i + 1).padStart(5, '0')}`)
        expect(copy.enName.length).toBeGreaterThan(5)
        expect(copy.viName.length).toBeGreaterThan(5)
      }

      expect(publishedCount).toBeGreaterThan(850)
      expect(draftCount).toBeGreaterThan(20)
      expect(scheduledCount).toBeGreaterThan(20)
    })
  })

  describe('CLI argument parser & production guard', () => {
    it('parses valid flags and rejects invalid --products or unknown flags', () => {
      expect(parsePerfSeedCliArgs([])).toEqual({
        clean: false,
        reset: false,
        productCount: DEFAULT_PERF_PRODUCT_COUNT,
      })
      expect(parsePerfSeedCliArgs(['--', '--clean'])).toEqual({
        clean: true,
        reset: false,
        productCount: DEFAULT_PERF_PRODUCT_COUNT,
      })
      expect(parsePerfSeedCliArgs(['--reset', '--products=500'])).toEqual({
        clean: false,
        reset: true,
        productCount: 500,
      })
      expect(() => parsePerfSeedCliArgs(['--products=5'])).toThrow(/Invalid --products/)
      expect(() => parsePerfSeedCliArgs(['--unknown'])).toThrow(/Unknown CLI argument/)
    })

    it('hard-blocks both seedPerfDataset and cleanPerfSeedData in production', async () => {
      const fakePrisma = {} as PrismaClient
      await expect(seedPerfDataset(fakePrisma, { nodeEnv: 'production' })).rejects.toThrow(/production/i)
      await expect(cleanPerfSeedData(fakePrisma, { nodeEnv: 'production' })).rejects.toThrow(/production/i)
    })
  })
})
