import { INestApplication } from '@nestjs/common'
import { DiscoveryModule, DiscoveryService, MetadataScanner } from '@nestjs/core'
import { Test, TestingModule } from '@nestjs/testing'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from 'src/app.module'
import { envConfig } from 'src/shared/config/env.config'
import { RoleName } from 'src/shared/constants/role.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { seedSystem } from '../prisma/seed'
import {
  DEV_CATALOG_FIXTURES,
  DEV_DEFAULT_PASSWORD,
  EXPECTED_SELLER_DEV_PERMISSION_COUNT,
  SELLER_DEV_PERMISSION_MODULES,
} from '../prisma/seeds/dev-catalog.data'
import { assertNonProductionEnvironment, parseDevSeedCliArgs, seedDevCatalog } from '../prisma/seeds/dev-seed.helper'
import { validateDevCatalogFixtures } from '../prisma/seeds/dev-seed.validator'
import { collectProtectedRoutes, syncPermissions } from '../scripts/sync-permissions'

interface Envelope<T> {
  statusCode: number
  message: string
  data: T
}

interface LoginResPayload {
  accessToken: string
  refreshToken: string
}

interface ProductListPayload {
  data: Array<{
    id: number
    name: string
    publishedAt: string | null
    createdById: number
  }>
  totalItems: number
}

describe('Database Seed Strategy — System Seed & Dev Catalog Seed (e2e)', () => {
  const apiPrefix = `/${envConfig.API_PREFIX.replace(/^\/+|\/+$/g, '')}`
  const runId = `seed_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`

  let app: INestApplication<App>
  let prismaService: PrismaService
  let manualProductId: number | null = null

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    }).compile()

    app = moduleFixture.createNestApplication()
    app.setGlobalPrefix(envConfig.API_PREFIX)
    await app.init()

    prismaService = app.get(PrismaService)

    await seedSystem(prismaService)
    const discoveryService = app.get(DiscoveryService)
    const metadataScanner = app.get(MetadataScanner)
    const routes = collectProtectedRoutes(discoveryService, metadataScanner, envConfig.API_PREFIX)
    await syncPermissions(prismaService, routes)
  })

  afterAll(async () => {
    if (manualProductId !== null) {
      await prismaService.product.deleteMany({ where: { id: manualProductId } })
    }

    const devUsers = await prismaService.user.findMany({
      where: { email: { in: DEV_CATALOG_FIXTURES.users.map((u) => u.email) } },
      select: { id: true },
    })
    const devUserIds = devUsers.map((u) => u.id)
    if (devUserIds.length > 0) {
      await prismaService.device.deleteMany({ where: { userId: { in: devUserIds } } })
    }

    await app.close()
  })

  describe('Group 1: Environment Guard, CLI Parser & Fixture Invariants', () => {
    it('blocks production environment and allows development/test', () => {
      expect(() => assertNonProductionEnvironment('production')).toThrow(/production/i)
      expect(() => assertNonProductionEnvironment('PRODUCTION')).toThrow(/production/i)
      expect(() => assertNonProductionEnvironment('development')).not.toThrow()
      expect(() => assertNonProductionEnvironment('test')).not.toThrow()
    })

    it('parses valid CLI flags and rejects unknown flags', () => {
      expect(parseDevSeedCliArgs([])).toEqual({ reset: false })
      expect(parseDevSeedCliArgs(['--reset'])).toEqual({ reset: true })
      expect(parseDevSeedCliArgs(['--', '--reset'])).toEqual({ reset: true })
      expect(() => parseDevSeedCliArgs(['--unknown'])).toThrow(/Unknown CLI argument/)
    })

    it('validates the full DEV_CATALOG_FIXTURES dataset with zero invariant violations', () => {
      expect(() => validateDevCatalogFixtures(DEV_CATALOG_FIXTURES)).not.toThrow()
    })

    it('rejects malformed fixtures before touching the database', () => {
      const badOptionFixtures = {
        ...DEV_CATALOG_FIXTURES,
        products: [
          {
            ...DEV_CATALOG_FIXTURES.products[0],
            variants: [{ value: 'Color', options: ['Dark-Blue'] }],
            skus: [{ value: 'Dark-Blue', price: 100000, stock: 5, image: 'https://placehold.co/600x600' }],
          },
        ],
      }
      expect(() => validateDevCatalogFixtures(badOptionFixtures)).toThrow(/schema invariant violation/)

      const badPriceFixtures = {
        ...DEV_CATALOG_FIXTURES,
        products: [
          {
            ...DEV_CATALOG_FIXTURES.products[4],
            basePrice: 500000,
            virtualPrice: 400000,
          },
        ],
      }
      expect(() => validateDevCatalogFixtures(badPriceFixtures)).toThrow(/Error\.InvalidVirtualPrice/)

      const level3CategoryFixtures = {
        ...DEV_CATALOG_FIXTURES,
        categories: [
          ...DEV_CATALOG_FIXTURES.categories,
          {
            key: 'level3-cat',
            name: 'Level 3 Invalid',
            logo: null,
            parentKey: 'smartphones',
            translations: [],
          },
        ],
      }
      expect(() => validateDevCatalogFixtures(level3CategoryFixtures)).toThrow(/exceeds 2-level hierarchy/)

      const badEmailFixtures = {
        ...DEV_CATALOG_FIXTURES,
        users: [
          {
            ...DEV_CATALOG_FIXTURES.users[0],
            email: 'seller1@gmail.com',
          },
        ],
      }
      expect(() => validateDevCatalogFixtures(badEmailFixtures)).toThrow(/must end with/)
    })

    it('refuses to run seedDevCatalog in production without writing to DB', async () => {
      await expect(seedDevCatalog(prismaService, { nodeEnv: 'production', reset: true })).rejects.toThrow(/production/i)
    })
  })

  describe('Group 2: System Seed (prisma/seed.ts) Idempotency & Language Recovery', () => {
    it('is idempotent on repeated runs and restores soft-deleted system languages', async () => {
      const secondRun = await seedSystem(prismaService)
      expect(secondRun.createdRoles).toEqual([])
      expect(secondRun.adminCreated).toBe(false)
      expect(secondRun.createdLanguages).toEqual([])
      expect(secondRun.restoredLanguages).toEqual([])

      // Simulate accidental soft-delete on 'vi' and verify recovery without PK collision
      await prismaService.language.update({
        where: { id: 'vi' },
        data: { deletedAt: new Date() },
      })

      const recoveryRun = await seedSystem(prismaService)
      expect(recoveryRun.restoredLanguages).toEqual(['vi'])

      const restoredVi = await prismaService.language.findUniqueOrThrow({ where: { id: 'vi' } })
      expect(restoredVi.deletedAt).toBeNull()
    })
  })

  describe('Group 3: Dev Catalog Seed, SELLER RBAC, Idempotency & HTTP Smoke Tests', () => {
    it('seeds the full catalog cleanly, connects 9 SELLER permissions, and is idempotent on rerun', async () => {
      const firstSummary = await seedDevCatalog(prismaService, {
        nodeEnv: 'test',
        reset: true,
        password: DEV_DEFAULT_PASSWORD,
      })

      const expectedSkuCount = DEV_CATALOG_FIXTURES.products.reduce((sum, product) => sum + product.skus.length, 0)

      expect(firstSummary.resetExecuted).toBe(true)
      expect(firstSummary.usersCreated).toBe(DEV_CATALOG_FIXTURES.users.length)
      expect(firstSummary.brandsCreated).toBe(DEV_CATALOG_FIXTURES.brands.length)
      expect(firstSummary.categoriesCreated).toBe(DEV_CATALOG_FIXTURES.categories.length)
      expect(firstSummary.productsCreated).toBe(DEV_CATALOG_FIXTURES.products.length)
      expect(firstSummary.skusCreated).toBe(expectedSkuCount)

      const [sellerRole, clientRole] = await Promise.all([
        prismaService.role.findFirstOrThrow({
          where: { name: RoleName.Seller, deletedAt: null },
          include: {
            permissions: {
              where: {
                module: { in: [...SELLER_DEV_PERMISSION_MODULES] },
                deletedAt: null,
              },
              select: { id: true },
            },
          },
        }),
        prismaService.role.findFirstOrThrow({
          where: { name: RoleName.Client, deletedAt: null },
          include: {
            permissions: {
              where: { deletedAt: null },
              select: { id: true },
            },
          },
        }),
      ])

      expect(sellerRole.permissions).toHaveLength(EXPECTED_SELLER_DEV_PERMISSION_COUNT)
      expect(clientRole.permissions).toHaveLength(0)

      // Second run without reset must create 0 duplicate entities
      const secondSummary = await seedDevCatalog(prismaService, {
        nodeEnv: 'test',
        reset: false,
        password: DEV_DEFAULT_PASSWORD,
      })

      expect(secondSummary.usersCreated).toBe(0)
      expect(secondSummary.usersSkipped).toBe(DEV_CATALOG_FIXTURES.users.length)
      expect(secondSummary.sellerPermissionsConnected).toBe(0)
      expect(secondSummary.brandsCreated).toBe(0)
      expect(secondSummary.brandsSkipped).toBe(DEV_CATALOG_FIXTURES.brands.length)
      expect(secondSummary.categoriesCreated).toBe(0)
      expect(secondSummary.categoriesSkipped).toBe(DEV_CATALOG_FIXTURES.categories.length)
      expect(secondSummary.productsCreated).toBe(0)
      expect(secondSummary.productsSkipped).toBe(DEV_CATALOG_FIXTURES.products.length)
      expect(secondSummary.skusCreated).toBe(0)
      expect(secondSummary.translationsCreated).toBe(0)
    })

    it('supports live Storefront, Seller RBAC/Ownership, Client 403, and Inactive 401 flows', async () => {
      // 1. Public Storefront hides drafts and future-scheduled products
      const storefrontRes = await request(app.getHttpServer())
        .get(`${apiPrefix}/products?page=1&limit=20&lang=vi`)
        .expect(200)

      const storefrontData = (storefrontRes.body as Envelope<ProductListPayload>).data
      const storefrontNames = storefrontData.data.map((p) => p.name)
      expect(storefrontNames).toContain('iPhone 16 Pro')
      expect(storefrontNames).toContain('Uniqlo Dry Crew Neck Tee')
      expect(storefrontNames).not.toContain('Sony WF-1000XM6 Draft')
      expect(storefrontNames).not.toContain('Nike Running Cap Draft')
      expect(storefrontNames).not.toContain('Apple Watch Ultra 3 Launch')
      expect(storefrontNames).not.toContain('Uniqlo Winter Hoodie Preorder')

      // 2. Inactive dev account is rejected with 401
      await request(app.getHttpServer())
        .post(`${apiPrefix}/auth/login`)
        .send({ email: 'inactive@dev.ecommerce.local', password: DEV_DEFAULT_PASSWORD })
        .expect(401)

      // 3. Seller1 can log in and manage own non-public products, but gets 403 on Seller2's product
      const seller1LoginRes = await request(app.getHttpServer())
        .post(`${apiPrefix}/auth/login`)
        .send({ email: 'seller1@dev.ecommerce.local', password: DEV_DEFAULT_PASSWORD })
        .expect(200)

      const seller1Token = (seller1LoginRes.body as Envelope<LoginResPayload>).data.accessToken

      const seller1NonPublicRes = await request(app.getHttpServer())
        .get(`${apiPrefix}/manage-product/products?isPublic=false&limit=20`)
        .set('Authorization', `Bearer ${seller1Token}`)
        .expect(200)

      const seller1NonPublicNames = (seller1NonPublicRes.body as Envelope<ProductListPayload>).data.data.map(
        (p) => p.name,
      )
      expect(seller1NonPublicNames).toContain('Sony WF-1000XM6 Draft')
      expect(seller1NonPublicNames).toContain('Apple Watch Ultra 3 Launch')
      expect(seller1NonPublicNames).not.toContain('Nike Running Cap Draft')

      const seller2Product = await prismaService.product.findFirstOrThrow({
        where: { name: 'Nike Air Force 1 Classic', deletedAt: null },
        select: { id: true },
      })

      await request(app.getHttpServer())
        .get(`${apiPrefix}/manage-product/products/${seller2Product.id}`)
        .set('Authorization', `Bearer ${seller1Token}`)
        .expect(403)

      // 4. Active Client can log in, but gets 403 on manage-product routes
      const clientLoginRes = await request(app.getHttpServer())
        .post(`${apiPrefix}/auth/login`)
        .send({ email: 'client1@dev.ecommerce.local', password: DEV_DEFAULT_PASSWORD })
        .expect(200)

      const clientToken = (clientLoginRes.body as Envelope<LoginResPayload>).data.accessToken

      await request(app.getHttpServer())
        .get(`${apiPrefix}/manage-product/products`)
        .set('Authorization', `Bearer ${clientToken}`)
        .expect(403)
    })
  })

  describe('Group 4: Scoped --reset Safety with External Manual Data', () => {
    it('recreates soft-deleted dev fixtures while preserving non-fixture manual data without P2003', async () => {
      const [seller1, appleBrand, smartphonesCat, iphoneProduct] = await Promise.all([
        prismaService.user.findFirstOrThrow({
          where: { email: 'seller1@dev.ecommerce.local', deletedAt: null },
        }),
        prismaService.brand.findFirstOrThrow({
          where: { name: 'Apple', deletedAt: null },
        }),
        prismaService.category.findFirstOrThrow({
          where: { name: 'Smartphones', deletedAt: null },
        }),
        prismaService.product.findFirstOrThrow({
          where: { name: 'iPhone 16 Pro', deletedAt: null },
        }),
      ])

      // Simulate manual testing: soft-delete a seeded product & create an extra manual product
      await prismaService.product.update({
        where: { id: iphoneProduct.id },
        data: { deletedAt: new Date(), deletedById: seller1.id },
      })

      const manualProduct = await prismaService.product.create({
        data: {
          name: `Manual Postman Product ${runId}`,
          publishedAt: new Date(),
          basePrice: 123456,
          virtualPrice: 150000,
          brandId: appleBrand.id,
          images: ['https://placehold.co/600x600?text=Manual'],
          variants: [],
          createdById: seller1.id,
          updatedById: seller1.id,
          categories: { connect: [{ id: smartphonesCat.id }] },
          skus: {
            create: [
              {
                value: '',
                price: 123456,
                stock: 3,
                image: 'https://placehold.co/600x600?text=Manual',
                createdById: seller1.id,
                updatedById: seller1.id,
              },
            ],
          },
        },
      })
      manualProductId = manualProduct.id

      const resetSummary = await seedDevCatalog(prismaService, {
        nodeEnv: 'test',
        reset: true,
        password: DEV_DEFAULT_PASSWORD,
      })

      // Referenced dev entities must be preserved safely instead of crashing P2003 or cascading manual data
      expect(resetSummary.resetResult?.skippedEntities).toEqual(
        expect.arrayContaining([
          `Brand:Apple#${appleBrand.id}`,
          `Category:Smartphones#${smartphonesCat.id}`,
          `User:seller1@dev.ecommerce.local#${seller1.id}`,
        ]),
      )

      // Manual product remains intact with its Brand and Category relation
      const preservedManual = await prismaService.product.findUnique({
        where: { id: manualProduct.id },
        include: { categories: { select: { id: true } } },
      })
      expect(preservedManual).not.toBeNull()
      expect(preservedManual?.deletedAt).toBeNull()
      expect(preservedManual?.brandId).toBe(appleBrand.id)
      expect(preservedManual?.categories.map((c) => c.id)).toContain(smartphonesCat.id)

      // Previously soft-deleted dev product is cleanly recreated active
      const restoredIphone = await prismaService.product.findFirst({
        where: { name: 'iPhone 16 Pro', createdById: seller1.id, deletedAt: null },
        include: { skus: { where: { deletedAt: null } } },
      })
      expect(restoredIphone).not.toBeNull()
      expect(restoredIphone?.skus).toHaveLength(4)
    })
  })
})
