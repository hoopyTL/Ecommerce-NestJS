import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { PrismaClient, UserStatus } from '@prisma/client'
import { RoleName } from 'src/shared/constants/role.constant'
import { HashingService } from 'src/shared/services/hashing.service'
import { parseSystemSeedCliArgs, seedSystem } from '../seed'
import { DEMO_CATALOG_FIXTURES, DemoCatalogFixtures } from './demo-catalog.data'
import { DEV_CATALOG_FIXTURES } from './dev-catalog.data'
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
        syncPasswords: false,
      })
      expect(
        parseDemoSeedCliArgs(['--', '--confirm-demo', '--reset', '--allow-local-fallback', '--sync-passwords']),
      ).toEqual({
        confirmDemo: true,
        reset: true,
        allowLocalFallback: true,
        syncPasswords: true,
      })
      expect(() => parseDemoSeedCliArgs(['--bad-flag'])).toThrow(/Unknown CLI argument/)

      expect(parseSystemSeedCliArgs([])).toEqual({ syncPasswords: false })
      expect(parseSystemSeedCliArgs(['--', '--sync-passwords'])).toEqual({ syncPasswords: true })
      expect(() => parseSystemSeedCliArgs(['--bad-flag'])).toThrow(/Unknown CLI argument/)
    })

    it('blocks execution without --confirm-demo, blocks --reset in production, and blocks --sync-passwords without explicit env password in production', async () => {
      expect(() => assertDemoSeedConfirmed(false)).toThrow(/--confirm-demo/)
      expect(() => assertDemoSeedConfirmed(true)).not.toThrow()

      const fakePrisma = {} as PrismaClient
      await expect(seedDemoCatalog(fakePrisma, { confirmDemo: false, nodeEnv: 'development' })).rejects.toThrow(
        /--confirm-demo/,
      )

      await expect(
        seedDemoCatalog(fakePrisma, { confirmDemo: true, reset: true, nodeEnv: 'production' }),
      ).rejects.toThrow(/production/i)

      await expect(
        seedDemoCatalog(fakePrisma, {
          confirmDemo: true,
          syncPasswords: true,
          hasExplicitPassword: false,
          nodeEnv: 'production',
        }),
      ).rejects.toThrow(/DEMO_SEED_PASSWORD/)

      await expect(
        seedSystem(fakePrisma, undefined, undefined, {
          syncPasswords: true,
          hasExplicitAdminPassword: false,
          nodeEnv: 'production',
        }),
      ).rejects.toThrow(/ADMIN_PASSWORD/)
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

    it('uses Vietnamese diacritics in every vi translation across demo and dev catalog fixtures', () => {
      const vietnameseDiacritics = /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/i

      const checkCatalog = (fixtures: {
        users: Array<{
          key: string
          translations: Array<{ languageId: string; address: string; description: string }>
        }>
        brands: Array<{
          key: string
          translations: Array<{ languageId: string; name: string; description: string }>
        }>
        categories: Array<{
          key: string
          translations: Array<{ languageId: string; name: string; description: string }>
        }>
        products: Array<{
          key: string
          translations: Array<{ languageId: string; name: string; description: string }>
        }>
      }) => {
        for (const user of fixtures.users) {
          for (const t of user.translations.filter((item) => item.languageId === 'vi')) {
            expect(t.address).toMatch(vietnameseDiacritics)
            expect(t.description).toMatch(vietnameseDiacritics)
          }
        }
        for (const brand of fixtures.brands) {
          for (const t of brand.translations.filter((item) => item.languageId === 'vi')) {
            expect(t.description).toMatch(vietnameseDiacritics)
          }
        }
        for (const cat of fixtures.categories) {
          for (const t of cat.translations.filter((item) => item.languageId === 'vi')) {
            expect(`${t.name} ${t.description}`).toMatch(vietnameseDiacritics)
          }
        }
        for (const prod of fixtures.products) {
          for (const t of prod.translations.filter((item) => item.languageId === 'vi')) {
            expect(t.description).toMatch(vietnameseDiacritics)
          }
        }
      }

      checkCatalog(DEMO_CATALOG_FIXTURES)
      checkCatalog(DEV_CATALOG_FIXTURES)
    })
  })

  describe('seedDemoCatalog idempotent translation sync on existing entities', () => {
    it('updates stale unaccented translations on existing demo records and makes 0 writes on rerun', async () => {
      const miniFixtures: DemoCatalogFixtures = {
        users: [
          {
            key: 'shop-tech',
            email: 'shop.tech@demo.ecommerce.local',
            name: 'TechVerse Flagship',
            phoneNumber: '0908000101',
            avatarAsset: 'avatars/shop-tech.webp',
            roleName: RoleName.Seller,
            status: UserStatus.ACTIVE,
            translations: [{ languageId: 'vi', address: '65 Lê Lợi, Quận 1', description: 'Gian hàng chính hãng.' }],
          },
        ],
        brands: [
          {
            key: 'logitech',
            name: 'Logitech',
            logoAsset: 'brands/logitech.webp',
            translations: [{ languageId: 'vi', name: 'Logitech', description: 'Chuột và bàn phím không dây.' }],
          },
        ],
        categories: [
          {
            key: 'workspace',
            name: 'Workspace',
            logoAsset: 'categories/workspace.webp',
            parentKey: null,
            translations: [{ languageId: 'vi', name: 'Bàn làm việc', description: 'Phụ kiện văn phòng.' }],
          },
        ],
        products: [
          {
            key: 'mx-keys',
            name: 'Logitech MX Keys S Wireless',
            sellerKey: 'shop-tech',
            brandKey: 'logitech',
            categoryKeys: ['workspace'],
            publishedOffsetDays: 1,
            basePrice: 2_690_000,
            virtualPrice: 2_990_000,
            imageAssets: ['products/logitech-mx-keys-s.webp'],
            variants: [],
            skus: [{ value: '', price: 2_690_000, stock: 10, imageAsset: 'products/logitech-mx-keys-s.webp' }],
            translations: [
              {
                languageId: 'vi',
                name: 'Bàn phím không dây Logitech MX Keys S',
                description: 'Phím lõm ôm ngón tay.',
              },
            ],
          },
        ],
        cartItems: [],
        orders: [],
      }

      const state = {
        userTrans: { id: 101, languageId: 'vi', address: '65 Le Loi, Quan 1', description: 'Gian hang chinh hang.' },
        brandTrans: { id: 201, languageId: 'vi', name: 'Logitech', description: 'Chuot va ban phim khong day.' },
        catTrans: { id: 301, languageId: 'vi', name: 'Ban lam viec', description: 'Phu kien van phong.' },
        prodTrans: {
          id: 401,
          languageId: 'vi',
          name: 'Ban phim khong day Logitech MX Keys S',
          description: 'Phim lom om ngon tay.',
        },
      }

      const mockPrisma = {
        role: {
          findMany: jest.fn().mockResolvedValue([
            { id: 1, name: RoleName.Admin, permissions: [] },
            { id: 2, name: RoleName.Client, permissions: [{ id: 10 }] },
            { id: 3, name: RoleName.Seller, permissions: [{ id: 20 }] },
          ]),
          update: jest.fn(),
        },
        language: {
          findMany: jest.fn().mockResolvedValue([{ id: 'en' }, { id: 'vi' }]),
        },
        permission: {
          findMany: jest.fn().mockResolvedValue([
            { id: 10, module: 'CART' },
            { id: 20, module: 'MANAGE-PRODUCT' },
          ]),
        },
        user: {
          findFirst: jest.fn().mockImplementation(({ where }: { where: { roleId?: number; email?: string } }) => {
            if (where.roleId === 1) return Promise.resolve({ id: 1 })
            return Promise.resolve({ id: 11, userTranslations: [state.userTrans] })
          }),
        },
        userTranslation: {
          create: jest.fn(),
          update: jest.fn().mockImplementation(({ data }: { data: { address: string; description: string } }) => {
            state.userTrans = { ...state.userTrans, address: data.address, description: data.description }
            return Promise.resolve(state.userTrans)
          }),
        },
        brand: {
          findFirst: jest
            .fn()
            .mockImplementation(() => Promise.resolve({ id: 21, brandTranslations: [state.brandTrans] })),
        },
        brandTranslation: {
          create: jest.fn(),
          update: jest.fn().mockImplementation(({ data }: { data: { name: string; description: string } }) => {
            state.brandTrans = { ...state.brandTrans, name: data.name, description: data.description }
            return Promise.resolve(state.brandTrans)
          }),
        },
        category: {
          findFirst: jest
            .fn()
            .mockImplementation(() => Promise.resolve({ id: 31, categoryTranslations: [state.catTrans] })),
        },
        categoryTranslation: {
          create: jest.fn(),
          update: jest.fn().mockImplementation(({ data }: { data: { name: string; description: string } }) => {
            state.catTrans = { ...state.catTrans, name: data.name, description: data.description }
            return Promise.resolve(state.catTrans)
          }),
        },
        product: {
          findFirst: jest.fn().mockImplementation(() =>
            Promise.resolve({
              id: 41,
              name: 'Logitech MX Keys S Wireless',
              productTranslations: [state.prodTrans],
              skus: [{ id: 51, value: '', price: 2_690_000, image: 'https://cdn/mx.webp' }],
            }),
          ),
        },
        productTranslation: {
          create: jest.fn(),
          update: jest.fn().mockImplementation(({ data }: { data: { name: string; description: string } }) => {
            state.prodTrans = { ...state.prodTrans, name: data.name, description: data.description }
            return Promise.resolve(state.prodTrans)
          }),
        },
      } as unknown as PrismaClient

      const mockS3: DemoMediaStorage = {
        isConfigured: () => true,
        objectExists: jest.fn().mockResolvedValue(true),
        uploadFile: jest.fn(),
        buildPublicUrl: (key: string) => `https://demo-bucket.s3.ap-southeast-1.amazonaws.com/${key}`,
      }

      const firstRun = await seedDemoCatalog(mockPrisma, {
        confirmDemo: true,
        fixtures: miniFixtures,
        s3Service: mockS3,
        rbacCacheService: null,
      })

      expect(firstRun.usersSkipped).toBe(1)
      expect(firstRun.brandsSkipped).toBe(1)
      expect(firstRun.categoriesSkipped).toBe(1)
      expect(firstRun.productsSkipped).toBe(1)
      expect(firstRun.translationsCreated).toBe(0)
      expect(firstRun.translationsUpdated).toBe(4)
      expect(state.catTrans.name).toBe('Bàn làm việc')
      expect(state.prodTrans.name).toBe('Bàn phím không dây Logitech MX Keys S')

      const secondRun = await seedDemoCatalog(mockPrisma, {
        confirmDemo: true,
        fixtures: miniFixtures,
        s3Service: mockS3,
        rbacCacheService: null,
      })

      expect(secondRun.translationsCreated).toBe(0)
      expect(secondRun.translationsUpdated).toBe(0)
      expect(secondRun.passwordsUpdated).toBe(0)
    })

    it('updates existing demo and admin passwords atomically with --sync-passwords and revokes refresh tokens idempotently', async () => {
      const fakeHash = (val: string) => Promise.resolve(`hashed:${val}`)
      const fakeCompare = (val: string, hashed: string) => Promise.resolve(hashed === `hashed:${val}`)
      const mockHashing = {
        hash: jest.fn(fakeHash),
        compare: jest.fn(fakeCompare),
      } as unknown as HashingService

      // 1. seedSystem --sync-passwords
      let adminPasswordHash = 'hashed:OldAdmin@123'
      const adminTokenDeleteMany = jest.fn().mockResolvedValue({ count: 2 })
      const adminPrisma = {
        role: {
          findFirst: jest.fn().mockResolvedValue({ id: 1 }),
          findFirstOrThrow: jest.fn().mockResolvedValue({ id: 1 }),
        },
        user: {
          findFirst: jest.fn().mockImplementation(() => Promise.resolve({ id: 1, password: adminPasswordHash })),
          update: jest.fn().mockImplementation(({ data }: { data: { password: string } }) => {
            adminPasswordHash = data.password
            return Promise.resolve({ id: 1 })
          }),
        },
        refreshToken: {
          deleteMany: adminTokenDeleteMany,
        },
        language: {
          findUnique: jest.fn().mockResolvedValue({ id: 'en', deletedAt: null }),
        },
        $transaction: jest.fn().mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(adminPrisma)),
      } as unknown as PrismaClient

      const adminConfig = {
        adminEmail: 'admin@ecommerce.local',
        adminName: 'Admin',
        adminPassword: 'NewPassword@123',
        adminPhoneNumber: '0900000000',
      }

      const firstAdminSync = await seedSystem(adminPrisma, adminConfig, mockHashing, {
        syncPasswords: true,
        hasExplicitAdminPassword: true,
        nodeEnv: 'production',
      })
      expect(firstAdminSync.adminCreated).toBe(false)
      expect(firstAdminSync.adminPasswordUpdated).toBe(true)
      expect(adminPasswordHash).toBe('hashed:NewPassword@123')
      expect(adminTokenDeleteMany).toHaveBeenCalledWith({ where: { userId: 1 } })

      const secondAdminSync = await seedSystem(adminPrisma, adminConfig, mockHashing, {
        syncPasswords: true,
        hasExplicitAdminPassword: true,
        nodeEnv: 'production',
      })
      expect(secondAdminSync.adminPasswordUpdated).toBe(false)
      expect(adminTokenDeleteMany).toHaveBeenCalledTimes(1)

      // 2. seedDemoCatalog --sync-passwords
      let demoPasswordHash = 'hashed:OldDemo@123'
      const demoTokenDeleteMany = jest.fn().mockResolvedValue({ count: 1 })
      const miniFixtures: DemoCatalogFixtures = {
        users: [
          {
            key: 'buyer-demo',
            email: 'buyer@demo.ecommerce.local',
            name: 'Linh Tran',
            phoneNumber: '0908000201',
            avatarAsset: 'avatars/buyer-demo.webp',
            roleName: RoleName.Client,
            status: UserStatus.ACTIVE,
            translations: [],
          },
        ],
        brands: [],
        categories: [],
        products: [],
        cartItems: [],
        orders: [],
      }

      const demoPrisma = {
        role: {
          findMany: jest.fn().mockResolvedValue([
            { id: 1, name: RoleName.Admin, permissions: [] },
            { id: 2, name: RoleName.Client, permissions: [{ id: 10 }] },
            { id: 3, name: RoleName.Seller, permissions: [{ id: 20 }] },
          ]),
        },
        language: { findMany: jest.fn().mockResolvedValue([{ id: 'en' }, { id: 'vi' }]) },
        permission: {
          findMany: jest.fn().mockResolvedValue([
            { id: 10, module: 'CART' },
            { id: 20, module: 'MANAGE-PRODUCT' },
          ]),
        },
        user: {
          findFirst: jest.fn().mockImplementation(({ where }: { where: { roleId?: number } }) => {
            if (where.roleId === 1) return Promise.resolve({ id: 1 })
            return Promise.resolve({ id: 11, password: demoPasswordHash, userTranslations: [] })
          }),
          update: jest.fn().mockImplementation(({ data }: { data: { password: string } }) => {
            demoPasswordHash = data.password
            return Promise.resolve({ id: 11 })
          }),
        },
        refreshToken: { deleteMany: demoTokenDeleteMany },
        $transaction: jest.fn().mockImplementation((fn: (tx: unknown) => Promise<unknown>) => fn(demoPrisma)),
      } as unknown as PrismaClient

      const mockS3: DemoMediaStorage = {
        isConfigured: () => true,
        objectExists: jest.fn().mockResolvedValue(true),
        uploadFile: jest.fn(),
        buildPublicUrl: (key: string) => `https://demo-bucket.s3.ap-southeast-1.amazonaws.com/${key}`,
      }

      const firstDemoSync = await seedDemoCatalog(demoPrisma, {
        confirmDemo: true,
        syncPasswords: true,
        hasExplicitPassword: true,
        nodeEnv: 'production',
        password: 'NewPassword@123',
        fixtures: miniFixtures,
        s3Service: mockS3,
        hashingService: mockHashing,
        rbacCacheService: null,
      })
      expect(firstDemoSync.passwordsUpdated).toBe(1)
      expect(demoPasswordHash).toBe('hashed:NewPassword@123')
      expect(demoTokenDeleteMany).toHaveBeenCalledWith({ where: { userId: 11 } })

      const secondDemoSync = await seedDemoCatalog(demoPrisma, {
        confirmDemo: true,
        syncPasswords: true,
        hasExplicitPassword: true,
        nodeEnv: 'production',
        password: 'NewPassword@123',
        fixtures: miniFixtures,
        s3Service: mockS3,
        hashingService: mockHashing,
        rbacCacheService: null,
      })
      expect(secondDemoSync.passwordsUpdated).toBe(0)
      expect(demoTokenDeleteMany).toHaveBeenCalledTimes(1)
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
