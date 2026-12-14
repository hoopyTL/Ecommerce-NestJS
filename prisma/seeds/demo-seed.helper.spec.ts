import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { PrismaClient } from '@prisma/client'
import { DEMO_CATALOG_FIXTURES } from './demo-catalog.data'
import { buildDemoS3Key, DemoMediaStorage, syncDemoMediaAssets } from './demo-media.helper'
import { assertDemoSeedConfirmed, parseDemoSeedCliArgs, seedDemoCatalog } from './demo-seed.helper'
import { collectDemoAssetPaths, validateDemoCatalogFixtures } from './demo-seed.validator'

describe('Demo Seed Helpers, Validator & Idempotent S3 Media Sync', () => {
  describe('CLI argument parser & safety guards', () => {
    it('parses valid CLI flags and rejects unknown flags', () => {
      expect(parseDemoSeedCliArgs([])).toEqual({
        confirmDemo: false,
        reset: false,
        allowLocalFallback: false,
      })
      expect(parseDemoSeedCliArgs(['--', '--confirm-demo', '--reset', '--allow-local-fallback'])).toEqual({
        confirmDemo: true,
        reset: true,
        allowLocalFallback: true,
      })
      expect(() => parseDemoSeedCliArgs(['--bad-flag'])).toThrow(/Unknown CLI argument/)
    })

    it('blocks execution without --confirm-demo and blocks --reset in production', async () => {
      expect(() => assertDemoSeedConfirmed(false)).toThrow(/--confirm-demo/)
      expect(() => assertDemoSeedConfirmed(true)).not.toThrow()

      const fakePrisma = {} as PrismaClient
      await expect(seedDemoCatalog(fakePrisma, { confirmDemo: false, nodeEnv: 'development' })).rejects.toThrow(
        /--confirm-demo/,
      )

      await expect(
        seedDemoCatalog(fakePrisma, { confirmDemo: true, reset: true, nodeEnv: 'production' }),
      ).rejects.toThrow(/production/i)
    })
  })

  describe('Fixture validation & demo-assets integrity', () => {
    it('validates the full 24-product DEMO_CATALOG_FIXTURES dataset and confirms every WebP asset exists on disk', () => {
      expect(DEMO_CATALOG_FIXTURES.products).toHaveLength(24)
      expect(() => validateDemoCatalogFixtures(DEMO_CATALOG_FIXTURES)).not.toThrow()
      expect(collectDemoAssetPaths(DEMO_CATALOG_FIXTURES).length).toBeGreaterThanOrEqual(45)
    })

    it('rejects malformed fixtures (wrong email domain, virtualPrice < basePrice, missing asset)', () => {
      const badEmail = {
        ...DEMO_CATALOG_FIXTURES,
        users: [{ ...DEMO_CATALOG_FIXTURES.users[0], email: 'shop@gmail.com' }],
      }
      expect(() => validateDemoCatalogFixtures(badEmail, { checkAssetsExist: false })).toThrow(/must end with/)

      const badPrice = {
        ...DEMO_CATALOG_FIXTURES,
        products: [
          {
            ...DEMO_CATALOG_FIXTURES.products[0],
            basePrice: 1_000_000,
            virtualPrice: 500_000,
          },
        ],
      }
      expect(() => validateDemoCatalogFixtures(badPrice, { checkAssetsExist: false })).toThrow(
        /Error\.InvalidVirtualPrice/,
      )

      const missingAsset = {
        ...DEMO_CATALOG_FIXTURES,
        brands: [{ ...DEMO_CATALOG_FIXTURES.brands[0], logoAsset: 'brands/does-not-exist.webp' }],
      }
      expect(() => validateDemoCatalogFixtures(missingAsset, { checkAssetsExist: true })).toThrow(
        /Missing demo asset file/,
      )
    })
  })

  describe('syncDemoMediaAssets (idempotent S3 & local fallback guard)', () => {
    it('skips S3 upload when HeadObject reports object exists and uploads only missing objects under images/demo/', async () => {
      const uploadedKeys: string[] = []
      const existingKey = buildDemoS3Key('brands/apple.webp')

      const mockS3: DemoMediaStorage = {
        isConfigured: () => true,
        objectExists: jest.fn((key: string) => Promise.resolve(key === existingKey)),
        uploadFile: jest.fn(({ key }: { key: string; body: Buffer; contentType: string }) => {
          uploadedKeys.push(key)
          return Promise.resolve(`https://demo-bucket.s3.ap-southeast-1.amazonaws.com/${key}`)
        }),
        buildPublicUrl: (key: string) => `https://demo-bucket.s3.ap-southeast-1.amazonaws.com/${key}`,
      }

      const result = await syncDemoMediaAssets(['brands/apple.webp', 'brands/samsung.webp', 'brands/apple.webp'], {
        s3Service: mockS3,
      })

      expect(result.mode).toBe('s3')
      expect(result.skippedExistingCount).toBe(1)
      expect(result.uploadedCount).toBe(1)
      expect(uploadedKeys).toEqual(['images/demo/brands/samsung.webp'])
      expect(result.urlsByAssetPath.get('brands/apple.webp')).toBe(
        'https://demo-bucket.s3.ap-southeast-1.amazonaws.com/images/demo/brands/apple.webp',
      )
      expect(result.urlsByAssetPath.get('brands/samsung.webp')).toBe(
        'https://demo-bucket.s3.ap-southeast-1.amazonaws.com/images/demo/brands/samsung.webp',
      )
    })

    it('rejects unconfigured S3 unless --allow-local-fallback is passed in non-production', async () => {
      const unconfiguredS3: DemoMediaStorage = {
        isConfigured: () => false,
        objectExists: jest.fn(),
        uploadFile: jest.fn(),
        buildPublicUrl: jest.fn(),
      }

      await expect(
        syncDemoMediaAssets(['brands/apple.webp'], {
          s3Service: unconfiguredS3,
          allowLocalFallback: false,
          nodeEnv: 'development',
        }),
      ).rejects.toThrow(/AWS S3 is not configured/)

      await expect(
        syncDemoMediaAssets(['brands/apple.webp'], {
          s3Service: unconfiguredS3,
          allowLocalFallback: true,
          nodeEnv: 'production',
        }),
      ).rejects.toThrow(/production/i)

      const tmpUploadDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'demo-media-test-'))
      try {
        const first = await syncDemoMediaAssets(['brands/apple.webp'], {
          s3Service: unconfiguredS3,
          allowLocalFallback: true,
          nodeEnv: 'development',
          uploadDir: tmpUploadDir,
          prefixStaticEndpoint: 'http://localhost:3000/api/v1/media/static',
        })
        expect(first.mode).toBe('local')
        expect(first.uploadedCount).toBe(1)
        expect(first.urlsByAssetPath.get('brands/apple.webp')).toBe(
          'http://localhost:3000/api/v1/media/static/demo-brands-apple.webp',
        )

        const second = await syncDemoMediaAssets(['brands/apple.webp'], {
          s3Service: unconfiguredS3,
          allowLocalFallback: true,
          nodeEnv: 'development',
          uploadDir: tmpUploadDir,
          prefixStaticEndpoint: 'http://localhost:3000/api/v1/media/static',
        })
        expect(second.uploadedCount).toBe(0)
        expect(second.skippedExistingCount).toBe(1)
      } finally {
        await fs.promises.rm(tmpUploadDir, { recursive: true, force: true })
      }
    })
  })
})
