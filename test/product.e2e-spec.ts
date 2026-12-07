import { INestApplication } from '@nestjs/common'
import { DiscoveryModule, DiscoveryService, MetadataScanner } from '@nestjs/core'
import { Test, TestingModule } from '@nestjs/testing'
import { Prisma, UserStatus } from '@prisma/client'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from 'src/app.module'
import { generateSKUs } from 'src/modules/product/product.helper'
import { envConfig } from 'src/shared/config/env.config'
import { RoleName } from 'src/shared/constants/role.constant'
import { HashingService } from 'src/shared/services/hashing.service'
import { PrismaService } from 'src/shared/services/prisma.service'
import { TokenService } from 'src/shared/services/token.service'
import { collectProtectedRoutes, syncPermissions } from '../scripts/sync-permissions'

interface Envelope<T> {
  statusCode: number
  message: string
  data: T
}

interface TranslationPayload {
  id: number
  productId: number
  languageId: string
  name: string
  description: string
}

interface SKUPayload {
  id: number
  value: string
  price: number
  stock: number
  image: string
  productId: number
  createdById: number
  updatedById: number | null
}

interface ProductListItemPayload {
  id: number
  name: string
  basePrice: number
  virtualPrice: number
  brandId: number
  publishedAt: string | null
  createdById: number
  productTranslations: TranslationPayload[]
}

interface ProductListResPayload {
  data: ProductListItemPayload[]
  totalItems: number
  page: number
  limit: number
  totalPages: number
}

interface ProductDetailPayload extends ProductListItemPayload {
  skus: SKUPayload[]
  brand: { id: number; name: string }
  categories: Array<{ id: number; name: string }>
  createdBy: Record<string, unknown>
}

interface ErrorBody {
  statusCode: number
  message: Array<{ message: string; path: string }> | string
  errors?: Array<{ field: string; message: string }>
}

describe('Product, ManageProduct & ProductTranslation Modules (e2e)', () => {
  const runId = `prod_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const apiPrefix = `/${envConfig.API_PREFIX.replace(/^\/+|\/+$/g, '')}`
  const viLangId = 'vi'
  const enLangId = 'en'
  const deletedLangId = `d${Math.random().toString(36).slice(2, 7)}`
  const testSellerRoleName = `__TEST_SELLER_${runId}`

  let app: INestApplication<App>
  let prismaService: PrismaService
  let hashingService: HashingService
  let tokenService: TokenService

  let testSellerRoleId: number
  let adminUserId: number
  let sellerAUserId: number
  let sellerBUserId: number
  let clientUserId: number

  let adminToken: string
  let sellerAToken: string
  let sellerBToken: string
  let clientToken: string

  let brandAId: number
  let brandBId: number
  let deletedBrandId: number
  let catAId: number
  let catBId: number
  let catToDeleteLaterId: number
  let deletedCatId: number

  const createdProductIds: number[] = []
  const createdBrandIds: number[] = []
  const createdCategoryIds: number[] = []
  const createdLanguageIds: string[] = []
  const createdUserIds: number[] = []

  const pastIso = new Date(Date.now() - 60_000).toISOString()
  const futureIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    }).compile()

    app = moduleFixture.createNestApplication()
    app.setGlobalPrefix(envConfig.API_PREFIX)
    await app.init()

    prismaService = app.get(PrismaService)
    hashingService = app.get(HashingService)
    tokenService = app.get(TokenService)

    const discoveryService = app.get(DiscoveryService)
    const metadataScanner = app.get(MetadataScanner)
    const routes = collectProtectedRoutes(discoveryService, metadataScanner, envConfig.API_PREFIX)
    await syncPermissions(prismaService, routes)

    const [adminRole, clientRole, hashedPassword, sellerPermissions] = await Promise.all([
      prismaService.role.findFirstOrThrow({
        where: { name: RoleName.Admin, isActive: true, deletedAt: null },
      }),
      prismaService.role.findFirstOrThrow({
        where: { name: RoleName.Client, isActive: true, deletedAt: null },
      }),
      hashingService.hash('ProductTest@123'),
      prismaService.permission.findMany({
        where: {
          module: { in: ['MANAGE-PRODUCT', 'PRODUCT-TRANSLATIONS'] },
          deletedAt: null,
        },
        select: { id: true },
      }),
    ])

    expect(sellerPermissions).toHaveLength(9)

    const testSellerRole = await prismaService.role.create({
      data: {
        name: testSellerRoleName,
        description: 'Isolated seller role for product e2e tests',
        isActive: true,
        permissions: {
          connect: sellerPermissions.map((p) => ({ id: p.id })),
        },
      },
    })
    testSellerRoleId = testSellerRole.id

    const [adminUser, sellerAUser, sellerBUser, clientUser] = await Promise.all([
      prismaService.user.create({
        data: {
          email: `prod-admin-${runId}@example.com`,
          name: `Product Admin ${runId}`,
          password: hashedPassword,
          phoneNumber: '0901000001',
          status: UserStatus.ACTIVE,
          roleId: adminRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `prod-seller-a-${runId}@example.com`,
          name: `Seller A ${runId}`,
          avatar: 'https://cdn.example.com/seller-a.png',
          password: hashedPassword,
          phoneNumber: '0901000002',
          status: UserStatus.ACTIVE,
          roleId: testSellerRoleId,
        },
      }),
      prismaService.user.create({
        data: {
          email: `prod-seller-b-${runId}@example.com`,
          name: `Seller B ${runId}`,
          avatar: 'https://cdn.example.com/seller-b.png',
          password: hashedPassword,
          phoneNumber: '0901000003',
          status: UserStatus.ACTIVE,
          roleId: testSellerRoleId,
        },
      }),
      prismaService.user.create({
        data: {
          email: `prod-client-${runId}@example.com`,
          name: `Product Client ${runId}`,
          password: hashedPassword,
          phoneNumber: '0901000004',
          status: UserStatus.ACTIVE,
          roleId: clientRole.id,
        },
      }),
    ])

    adminUserId = adminUser.id
    sellerAUserId = sellerAUser.id
    sellerBUserId = sellerBUser.id
    clientUserId = clientUser.id
    createdUserIds.push(adminUserId, sellerAUserId, sellerBUserId, clientUserId)
    ;[adminToken, sellerAToken, sellerBToken, clientToken] = await Promise.all([
      tokenService.signAccessToken({
        userId: adminUserId,
        deviceId: 1,
        roleId: adminRole.id,
        roleName: adminRole.name,
      }),
      tokenService.signAccessToken({
        userId: sellerAUserId,
        deviceId: 1,
        roleId: testSellerRoleId,
        roleName: testSellerRole.name,
      }),
      tokenService.signAccessToken({
        userId: sellerBUserId,
        deviceId: 1,
        roleId: testSellerRoleId,
        roleName: testSellerRole.name,
      }),
      tokenService.signAccessToken({
        userId: clientUserId,
        deviceId: 1,
        roleId: clientRole.id,
        roleName: clientRole.name,
      }),
    ])

    for (const lang of [
      { id: viLangId, name: 'Vietnamese' },
      { id: enLangId, name: 'English' },
    ]) {
      const existing = await prismaService.language.findUnique({ where: { id: lang.id } })
      if (!existing) {
        await prismaService.language.create({
          data: { id: lang.id, name: lang.name, createdById: adminUserId, updatedById: adminUserId },
        })
        createdLanguageIds.push(lang.id)
      }
    }

    await prismaService.language.create({
      data: {
        id: deletedLangId,
        name: 'Soft Deleted Lang',
        deletedAt: new Date(),
        createdById: adminUserId,
        updatedById: adminUserId,
        deletedById: adminUserId,
      },
    })
    createdLanguageIds.push(deletedLangId)

    const [brandA, brandB, deletedBrand, catA, catB, catToDeleteLater, deletedCat] = await Promise.all([
      prismaService.brand.create({
        data: {
          name: `Brand A ${runId}`,
          logo: 'https://cdn.example.com/brand-a.png',
          createdById: adminUserId,
          updatedById: adminUserId,
        },
      }),
      prismaService.brand.create({
        data: {
          name: `Brand B ${runId}`,
          logo: 'https://cdn.example.com/brand-b.png',
          createdById: adminUserId,
          updatedById: adminUserId,
        },
      }),
      prismaService.brand.create({
        data: {
          name: `Deleted Brand ${runId}`,
          logo: 'https://cdn.example.com/brand-deleted.png',
          deletedAt: new Date(),
          createdById: adminUserId,
          updatedById: adminUserId,
          deletedById: adminUserId,
        },
      }),
      prismaService.category.create({
        data: {
          name: `Category A ${runId}`,
          createdById: adminUserId,
          updatedById: adminUserId,
        },
      }),
      prismaService.category.create({
        data: {
          name: `Category B ${runId}`,
          createdById: adminUserId,
          updatedById: adminUserId,
        },
      }),
      prismaService.category.create({
        data: {
          name: `Category Ephemeral ${runId}`,
          createdById: adminUserId,
          updatedById: adminUserId,
        },
      }),
      prismaService.category.create({
        data: {
          name: `Deleted Category ${runId}`,
          deletedAt: new Date(),
          createdById: adminUserId,
          updatedById: adminUserId,
          deletedById: adminUserId,
        },
      }),
    ])

    brandAId = brandA.id
    brandBId = brandB.id
    deletedBrandId = deletedBrand.id
    catAId = catA.id
    catBId = catB.id
    catToDeleteLaterId = catToDeleteLater.id
    deletedCatId = deletedCat.id

    createdBrandIds.push(brandAId, brandBId, deletedBrandId)
    createdCategoryIds.push(catAId, catBId, catToDeleteLaterId, deletedCatId)
  })

  afterAll(async () => {
    if (createdProductIds.length > 0) {
      await prismaService.product.deleteMany({
        where: { id: { in: createdProductIds } },
      })
    }
    if (createdCategoryIds.length > 0) {
      await prismaService.category.deleteMany({
        where: { id: { in: createdCategoryIds } },
      })
    }
    if (createdBrandIds.length > 0) {
      await prismaService.brand.deleteMany({
        where: { id: { in: createdBrandIds } },
      })
    }
    if (createdLanguageIds.length > 0) {
      await prismaService.language.deleteMany({
        where: { id: { in: createdLanguageIds } },
      })
    }
    if (createdUserIds.length > 0) {
      await prismaService.user.deleteMany({
        where: { id: { in: createdUserIds } },
      })
    }
    if (testSellerRoleId) {
      await prismaService.role.deleteMany({
        where: { id: testSellerRoleId },
      })
    }
    await app.close()
  })

  it('Case 1 (Happy path): supports storefront filter/sort/i18n, preserves sku.id on 3-way sync, honors publishedAt semantics, and filters manage list', async () => {
    // 1. Seller A creates draft product without variants (1 default SKU '')
    const draftRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        name: `Draft Mug ${runId}`,
        publishedAt: null,
        basePrice: 100000,
        virtualPrice: 120000,
        brandId: brandAId,
        images: ['https://cdn.example.com/mug.jpg'],
        categories: [catAId],
        variants: [],
        skus: [{ value: '', price: 100000, stock: 5, image: '' }],
      })
      .expect(201)
    const draftProductId = (draftRes.body as Envelope<ProductDetailPayload>).data.id
    createdProductIds.push(draftProductId)

    // 2. Seller A creates published multi-variant product (4 SKUs)
    const poloRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        name: `Polo Alpha ${runId}`,
        publishedAt: pastIso,
        basePrice: 200000,
        virtualPrice: 250000,
        brandId: brandAId,
        images: ['https://cdn.example.com/polo.jpg'],
        categories: [catAId, catToDeleteLaterId],
        variants: [
          { value: 'Color', options: ['Red', 'Blue'] },
          { value: 'Size', options: ['M', 'L'] },
        ],
        skus: [
          { value: 'Red-M', price: 200000, stock: 10, image: 'https://cdn.example.com/rm.jpg' },
          { value: 'Red-L', price: 210000, stock: 8, image: 'https://cdn.example.com/rl.jpg' },
          { value: 'Blue-M', price: 205000, stock: 7, image: 'https://cdn.example.com/bm.jpg' },
          { value: 'Blue-L', price: 215000, stock: 6, image: 'https://cdn.example.com/bl.jpg' },
        ],
      })
      .expect(201)
    const polo = (poloRes.body as Envelope<ProductDetailPayload>).data
    createdProductIds.push(polo.id)
    expect(polo.skus).toHaveLength(4)

    // Add vi and en translations for Seller A's published product
    await request(app.getHttpServer())
      .post(`${apiPrefix}/product-translations`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        productId: polo.id,
        languageId: viLangId,
        name: `Áo Polo Cổ Điển ${runId}`,
        description: 'Chất liệu cotton thoáng mát',
      })
      .expect(201)

    await request(app.getHttpServer())
      .post(`${apiPrefix}/product-translations`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        productId: polo.id,
        languageId: enLangId,
        name: `Classic Polo ${runId}`,
        description: 'Breathable cotton fabric',
      })
      .expect(201)

    // 3. Seller B creates 2nd published product + 1 future scheduled product
    const jacketRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${sellerBToken}`)
      .send({
        name: `Jacket Beta ${runId}`,
        publishedAt: pastIso,
        basePrice: 500000,
        virtualPrice: 600000,
        brandId: brandBId,
        images: ['https://cdn.example.com/jacket.jpg'],
        categories: [catBId],
        variants: [],
        skus: [{ value: '', price: 500000, stock: 20, image: 'https://cdn.example.com/jacket.jpg' }],
      })
      .expect(201)
    const jacketId = (jacketRes.body as Envelope<ProductDetailPayload>).data.id
    createdProductIds.push(jacketId)

    const scheduledRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${sellerBToken}`)
      .send({
        name: `Scheduled Sneaker ${runId}`,
        publishedAt: futureIso,
        basePrice: 800000,
        virtualPrice: 900000,
        brandId: brandBId,
        images: ['https://cdn.example.com/sneaker.jpg'],
        categories: [catBId],
        variants: [],
        skus: [{ value: '', price: 800000, stock: 15, image: '' }],
      })
      .expect(201)
    const scheduledProductId = (scheduledRes.body as Envelope<ProductDetailPayload>).data.id
    createdProductIds.push(scheduledProductId)

    // 4. Public GET /products (no JWT) excludes draft & scheduled future product
    const publicListRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/products?brandIds=${brandAId}&brandIds=${brandBId}&orderBy=price&sortBy=asc`)
      .set('Accept-Language', 'vi')
      .expect(200)
    const publicList = (publicListRes.body as Envelope<ProductListResPayload>).data
    expect(publicList.data.map((item) => item.id)).toEqual([polo.id, jacketId])
    expect(publicList.data[0].productTranslations).toHaveLength(1)
    expect(publicList.data[0].productTranslations[0].languageId).toBe(viLangId)

    // Price sort desc + sale sort + createdAt sort
    const priceDescRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/products?brandIds=${brandAId}&brandIds=${brandBId}&orderBy=price&sortBy=desc`)
      .expect(200)
    expect((priceDescRes.body as Envelope<ProductListResPayload>).data.data.map((i) => i.id)).toEqual([
      jacketId,
      polo.id,
    ])

    await request(app.getHttpServer())
      .get(`${apiPrefix}/products?brandIds=${brandAId}&brandIds=${brandBId}&orderBy=sale&sortBy=desc`)
      .expect(200)

    // Filter by Vietnamese translated name (case-insensitive) + ?lang=en + ?lang=all
    const searchViRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/products`)
      .query({ name: `áo polo cổ điển ${runId}`, lang: 'en' })
      .expect(200)
    const searchViData = (searchViRes.body as Envelope<ProductListResPayload>).data
    expect(searchViData.data.map((i) => i.id)).toEqual([polo.id])
    expect(searchViData.data[0].productTranslations).toHaveLength(1)
    expect(searchViData.data[0].productTranslations[0].languageId).toBe(enLangId)

    const allLangRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/products?brandIds=${brandAId}&lang=all`)
      .expect(200)
    expect((allLangRes.body as Envelope<ProductListResPayload>).data.data[0].productTranslations).toHaveLength(2)

    // Filter by categories, price range, createdById
    const filteredRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/products`)
      .query({ categories: catBId, minPrice: 400000, maxPrice: 550000, createdById: sellerBUserId })
      .expect(200)
    expect((filteredRes.body as Envelope<ProductListResPayload>).data.data.map((i) => i.id)).toEqual([jacketId])

    // 5. Public GET /products/:id strips Shop PII & hides draft / future scheduled products (404)
    const detailRes = await request(app.getHttpServer()).get(`${apiPrefix}/products/${polo.id}?lang=vi`).expect(200)
    const detail = (detailRes.body as Envelope<ProductDetailPayload>).data
    expect(detail.skus).toHaveLength(4)
    expect(detail.brand.id).toBe(brandAId)
    expect(detail.categories.map((c) => c.id)).toEqual(expect.arrayContaining([catAId, catToDeleteLaterId]))
    expect(detail.createdBy).toEqual({
      id: sellerAUserId,
      name: `Seller A ${runId}`,
      avatar: 'https://cdn.example.com/seller-a.png',
    })
    expect('email' in detail.createdBy).toBe(false)
    expect('password' in detail.createdBy).toBe(false)
    expect('totpSecret' in detail.createdBy).toBe(false)
    expect('phoneNumber' in detail.createdBy).toBe(false)

    await request(app.getHttpServer()).get(`${apiPrefix}/products/${draftProductId}`).expect(404)
    await request(app.getHttpServer()).get(`${apiPrefix}/products/${scheduledProductId}`).expect(404)

    // 6. 3-way SKU sync preserves existing sku.id, soft-deletes dropped SKUs, creates new SKUs, and allows recreating soft-deleted variant
    const originalIdByValue = new Map(polo.skus.map((s) => [s.value, s.id]))
    const putBodyBase = {
      name: `Polo Alpha ${runId}`,
      basePrice: 200000,
      virtualPrice: 250000,
      brandId: brandAId,
      images: ['https://cdn.example.com/polo-v2.jpg'],
      categories: [catAId, catToDeleteLaterId],
      variants: [
        { value: 'Color', options: ['Red', 'Green'] },
        { value: 'Size', options: ['M', 'L'] },
      ],
      skus: [
        { value: 'Red-M', price: 220000, stock: 25, image: 'https://cdn.example.com/rm-v2.jpg' },
        { value: 'Red-L', price: 230000, stock: 18, image: 'https://cdn.example.com/rl-v2.jpg' },
        { value: 'Green-M', price: 240000, stock: 12, image: 'https://cdn.example.com/gm.jpg' },
        { value: 'Green-L', price: 250000, stock: 9, image: 'https://cdn.example.com/gl.jpg' },
      ],
    }

    // Omit publishedAt (undefined) -> must preserve previous publishedAt!
    const updatedRes = await request(app.getHttpServer())
      .put(`${apiPrefix}/manage-product/products/${polo.id}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send(putBodyBase)
      .expect(200)
    const updatedPolo = (updatedRes.body as Envelope<ProductDetailPayload>).data
    expect(updatedPolo.publishedAt).toBe(polo.publishedAt)

    const updatedIdByValue = new Map(updatedPolo.skus.map((s) => [s.value, s]))
    expect(updatedIdByValue.get('Red-M')?.id).toBe(originalIdByValue.get('Red-M'))
    expect(updatedIdByValue.get('Red-M')?.price).toBe(220000)
    expect(updatedIdByValue.get('Red-L')?.id).toBe(originalIdByValue.get('Red-L'))
    expect(updatedIdByValue.get('Red-L')?.stock).toBe(18)
    expect(updatedIdByValue.has('Green-M')).toBe(true)
    expect(updatedIdByValue.has('Green-L')).toBe(true)

    const droppedSkusInDb = await prismaService.sKU.findMany({
      where: { id: { in: [originalIdByValue.get('Blue-M')!, originalIdByValue.get('Blue-L')!] } },
    })
    expect(droppedSkusInDb.every((s) => s.deletedAt !== null && s.deletedById === sellerAUserId)).toBe(true)

    // Re-add previously soft-deleted 'Blue' variant (proves Partial Unique Index allows recreation)
    await request(app.getHttpServer())
      .put(`${apiPrefix}/manage-product/products/${polo.id}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        ...putBodyBase,
        variants: [
          { value: 'Color', options: ['Red', 'Blue'] },
          { value: 'Size', options: ['M', 'L'] },
        ],
        skus: [
          { value: 'Red-M', price: 220000, stock: 25, image: 'https://cdn.example.com/rm-v2.jpg' },
          { value: 'Red-L', price: 230000, stock: 18, image: 'https://cdn.example.com/rl-v2.jpg' },
          { value: 'Blue-M', price: 225000, stock: 11, image: 'https://cdn.example.com/bm-v2.jpg' },
          { value: 'Blue-L', price: 235000, stock: 10, image: 'https://cdn.example.com/bl-v2.jpg' },
        ],
      })
      .expect(200)

    // Explicit publishedAt: null -> becomes draft (hidden from public Storefront)
    await request(app.getHttpServer())
      .put(`${apiPrefix}/manage-product/products/${polo.id}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        ...putBodyBase,
        publishedAt: null,
      })
      .expect(200)
    await request(app.getHttpServer()).get(`${apiPrefix}/products/${polo.id}`).expect(404)

    // Restore publishedAt so manage list tests see both 1 draft + 1 published for Seller A
    await request(app.getHttpServer())
      .put(`${apiPrefix}/manage-product/products/${polo.id}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        ...putBodyBase,
        publishedAt: pastIso,
      })
      .expect(200)

    // 7. Manage list filtering (?isPublic=true, ?isPublic=false, ?isPublic=false&name=...)
    const manageAll = await request(app.getHttpServer())
      .get(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(200)
    expect((manageAll.body as Envelope<ProductListResPayload>).data.data.map((i) => i.id)).toEqual(
      expect.arrayContaining([draftProductId, polo.id]),
    )
    expect((manageAll.body as Envelope<ProductListResPayload>).data.data.map((i) => i.id)).not.toContain(jacketId)

    const managePublic = await request(app.getHttpServer())
      .get(`${apiPrefix}/manage-product/products?isPublic=true`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(200)
    expect((managePublic.body as Envelope<ProductListResPayload>).data.data.map((i) => i.id)).toEqual([polo.id])

    const manageDraft = await request(app.getHttpServer())
      .get(`${apiPrefix}/manage-product/products`)
      .query({ isPublic: 'false', name: `draft mug ${runId}` })
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(200)
    expect((manageDraft.body as Envelope<ProductListResPayload>).data.data.map((i) => i.id)).toEqual([draftProductId])
  })

  it('Case 2 (AuthZ/IDOR/Validation): enforces RBAC 403, blocks cross-shop IDOR & hijacking, preserves Seller SKU.createdById on Admin PUT, and returns 400 on invalid payloads', async () => {
    // Seed 1 product + translation for Seller A and 1 product + translation for Seller B
    const sellerAProdRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        name: `AuthZ Prod A ${runId}`,
        publishedAt: pastIso,
        basePrice: 120000,
        virtualPrice: 150000,
        brandId: brandAId,
        images: ['https://cdn.example.com/a.jpg'],
        categories: [catAId],
        variants: [],
        skus: [{ value: '', price: 120000, stock: 5, image: '' }],
      })
      .expect(201)
    const sellerAProdId = (sellerAProdRes.body as Envelope<ProductDetailPayload>).data.id
    createdProductIds.push(sellerAProdId)

    const sellerATransRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/product-translations`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        productId: sellerAProdId,
        languageId: viLangId,
        name: `SP A Vi ${runId}`,
        description: 'Desc A',
      })
      .expect(201)
    const sellerATransId = (sellerATransRes.body as Envelope<TranslationPayload>).data.id

    const sellerBProdRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${sellerBToken}`)
      .send({
        name: `AuthZ Prod B ${runId}`,
        publishedAt: pastIso,
        basePrice: 300000,
        virtualPrice: 350000,
        brandId: brandBId,
        images: ['https://cdn.example.com/b.jpg'],
        categories: [catBId],
        variants: [],
        skus: [{ value: '', price: 300000, stock: 8, image: '' }],
      })
      .expect(201)
    const sellerBProdId = (sellerBProdRes.body as Envelope<ProductDetailPayload>).data.id
    createdProductIds.push(sellerBProdId)

    const sellerBTransRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/product-translations`)
      .set('Authorization', `Bearer ${sellerBToken}`)
      .send({
        productId: sellerBProdId,
        languageId: viLangId,
        name: `SP B Vi ${runId}`,
        description: 'Desc B',
      })
      .expect(201)
    const sellerBTransId = (sellerBTransRes.body as Envelope<TranslationPayload>).data.id

    // 1. CLIENT forbidden on all 9 protected routes (403)
    const validProductBody = {
      name: `Client Hack ${runId}`,
      publishedAt: null,
      basePrice: 100000,
      virtualPrice: 110000,
      brandId: brandAId,
      images: [],
      categories: [catAId],
      variants: [],
      skus: [{ value: '', price: 100000, stock: 1, image: '' }],
    }
    const validTransBody = {
      productId: sellerAProdId,
      languageId: enLangId,
      name: 'Client Hack Trans',
      description: 'Desc',
    }

    await request(app.getHttpServer())
      .get(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${clientToken}`)
      .expect(403)
    await request(app.getHttpServer())
      .get(`${apiPrefix}/manage-product/products/${sellerAProdId}`)
      .set('Authorization', `Bearer ${clientToken}`)
      .expect(403)
    await request(app.getHttpServer())
      .post(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send(validProductBody)
      .expect(403)
    await request(app.getHttpServer())
      .put(`${apiPrefix}/manage-product/products/${sellerAProdId}`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send(validProductBody)
      .expect(403)
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/manage-product/products/${sellerAProdId}`)
      .set('Authorization', `Bearer ${clientToken}`)
      .expect(403)
    await request(app.getHttpServer())
      .get(`${apiPrefix}/product-translations/${sellerATransId}`)
      .set('Authorization', `Bearer ${clientToken}`)
      .expect(403)
    await request(app.getHttpServer())
      .post(`${apiPrefix}/product-translations`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send(validTransBody)
      .expect(403)
    await request(app.getHttpServer())
      .put(`${apiPrefix}/product-translations/${sellerATransId}`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send(validTransBody)
      .expect(403)
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/product-translations/${sellerATransId}`)
      .set('Authorization', `Bearer ${clientToken}`)
      .expect(403)

    // 2. Seller A cross-shop IDOR attempts against Seller B -> all 403
    await request(app.getHttpServer())
      .get(`${apiPrefix}/manage-product/products?createdById=${sellerBUserId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(403)
    await request(app.getHttpServer())
      .get(`${apiPrefix}/manage-product/products/${sellerBProdId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(403)
    await request(app.getHttpServer())
      .put(`${apiPrefix}/manage-product/products/${sellerBProdId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send(validProductBody)
      .expect(403)
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/manage-product/products/${sellerBProdId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(403)
    await request(app.getHttpServer())
      .get(`${apiPrefix}/product-translations/${sellerBTransId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(403)
    await request(app.getHttpServer())
      .post(`${apiPrefix}/product-translations`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        productId: sellerBProdId,
        languageId: enLangId,
        name: 'Injected into Seller B',
        description: 'Hack',
      })
      .expect(403)
    await request(app.getHttpServer())
      .put(`${apiPrefix}/product-translations/${sellerBTransId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        productId: sellerBProdId,
        languageId: viLangId,
        name: 'Hijack Seller B Trans',
        description: 'Hack',
      })
      .expect(403)
    // Cross-shop translation hijacking: Seller A edits OWN translation pointing body.productId to Seller B's product!
    await request(app.getHttpServer())
      .put(`${apiPrefix}/product-translations/${sellerATransId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        productId: sellerBProdId,
        languageId: enLangId,
        name: 'Hijacked into Seller B',
        description: 'Cross-shop attack',
      })
      .expect(403)
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/product-translations/${sellerBTransId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(403)

    // 3. ADMIN updates Seller B's product adding NEW SKUs -> Product.createdById & new SKU.createdById MUST stay Seller B!
    await request(app.getHttpServer())
      .put(`${apiPrefix}/manage-product/products/${sellerBProdId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Admin Edited Prod B ${runId}`,
        publishedAt: pastIso,
        basePrice: 310000,
        virtualPrice: 360000,
        brandId: brandBId,
        images: ['https://cdn.example.com/b-admin.jpg'],
        categories: [catBId],
        variants: [{ value: 'Size', options: ['S', 'M'] }],
        skus: [
          { value: 'S', price: 310000, stock: 5, image: '' },
          { value: 'M', price: 320000, stock: 6, image: '' },
        ],
      })
      .expect(200)

    const [dbProdB, dbActiveSkusB] = await Promise.all([
      prismaService.product.findUniqueOrThrow({ where: { id: sellerBProdId } }),
      prismaService.sKU.findMany({ where: { productId: sellerBProdId, deletedAt: null } }),
    ])
    expect(dbProdB.createdById).toBe(sellerBUserId)
    expect(dbProdB.updatedById).toBe(adminUserId)
    expect(dbActiveSkusB).toHaveLength(2)
    for (const sku of dbActiveSkusB) {
      expect(sku.createdById).toBe(sellerBUserId)
      expect(sku.updatedById).toBe(adminUserId)
    }

    // ADMIN updates Seller B's translation -> 200
    await request(app.getHttpServer())
      .put(`${apiPrefix}/product-translations/${sellerBTransId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        productId: sellerBProdId,
        languageId: viLangId,
        name: `Admin Edited SP B Vi ${runId}`,
        description: 'Admin moderated',
      })
      .expect(200)

    // 4. Validation 400 checks
    const invalidBodies = [
      { ...validProductBody, basePrice: 0 },
      { ...validProductBody, virtualPrice: 0 },
      { ...validProductBody, skus: [{ value: '', price: 0, stock: 1, image: '' }] },
      { ...validProductBody, basePrice: 200000, virtualPrice: 150000 }, // Error.InvalidVirtualPrice
      { ...validProductBody, images: Array.from({ length: 21 }, (_, i) => `https://cdn.example.com/${i}.jpg`) },
      {
        ...validProductBody,
        variants: [
          { value: 'Size', options: ['M'] },
          { value: 'size', options: ['L'] },
        ],
        skus: [{ value: 'M-L', price: 100000, stock: 1, image: '' }],
      },
      {
        ...validProductBody,
        variants: [{ value: 'Color', options: ['Red-Dark'] }],
        skus: [{ value: 'Red-Dark', price: 100000, stock: 1, image: '' }],
      },
      {
        ...validProductBody,
        variants: [{ value: 'Size', options: ['S', 'M'] }],
        skus: [{ value: 'S', price: 100000, stock: 1, image: '' }],
      },
      { ...validProductBody, categories: [catAId, catAId] },
      { ...validProductBody, publishedAt: 0 },
    ]

    for (const badBody of invalidBodies) {
      await request(app.getHttpServer())
        .post(`${apiPrefix}/manage-product/products`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .send(badBody)
        .expect(400)
    }

    await request(app.getHttpServer()).get(`${apiPrefix}/products?minPrice=500&maxPrice=100`).expect(400)
    await request(app.getHttpServer())
      .get(`${apiPrefix}/manage-product/products?isPublic=invalid`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(400)
  })

  it('Case 3 (Soft-delete traps, DB P2002 & Cascade Delete): enforces active FK checks, SKU partial unique index, translation recreation, and atomic 3-step cascade soft-delete', async () => {
    const baseBody = {
      name: `Trap Prod ${runId}`,
      publishedAt: pastIso,
      basePrice: 180000,
      virtualPrice: 220000,
      brandId: brandAId,
      images: ['https://cdn.example.com/trap.jpg'],
      categories: [catAId, catToDeleteLaterId],
      variants: [{ value: 'Size', options: ['M', 'L'] }],
      skus: [
        { value: 'M', price: 180000, stock: 5, image: '' },
        { value: 'L', price: 190000, stock: 4, image: '' },
      ],
    }

    // Soft-deleted brand or category -> 404
    await request(app.getHttpServer())
      .post(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({ ...baseBody, brandId: deletedBrandId })
      .expect(404)

    await request(app.getHttpServer())
      .post(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({ ...baseBody, categories: [catAId, deletedCatId] })
      .expect(404)

    // Create valid product + soft-delete attached category afterwards -> GET /products/:id still 200 without deleted category
    const prodRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send(baseBody)
      .expect(201)
    const prodId = (prodRes.body as Envelope<ProductDetailPayload>).data.id
    createdProductIds.push(prodId)

    await prismaService.category.update({
      where: { id: catToDeleteLaterId },
      data: { deletedAt: new Date(), deletedById: adminUserId },
    })

    const detailAfterCatDel = await request(app.getHttpServer()).get(`${apiPrefix}/products/${prodId}`).expect(200)
    expect((detailAfterCatDel.body as Envelope<ProductDetailPayload>).data.categories.map((c) => c.id)).toEqual([
      catAId,
    ])

    // Direct PostgreSQL check of Partial Unique Index SKU_productId_value_unique_active
    await expect(
      prismaService.sKU.create({
        data: {
          productId: prodId,
          value: 'M',
          price: 180000,
          stock: 1,
          image: '',
          createdById: sellerAUserId,
          updatedById: sellerAUserId,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' } satisfies Partial<Prisma.PrismaClientKnownRequestError>)

    const existingSkuM = await prismaService.sKU.findFirstOrThrow({
      where: { productId: prodId, value: 'M', deletedAt: null },
    })
    await prismaService.sKU.update({
      where: { id: existingSkuM.id },
      data: { deletedAt: new Date(), deletedById: sellerAUserId },
    })
    const recreatedSkuM = await prismaService.sKU.create({
      data: {
        productId: prodId,
        value: 'M',
        price: 185000,
        stock: 3,
        image: '',
        createdById: sellerAUserId,
        updatedById: sellerAUserId,
      },
    })
    expect(recreatedSkuM.id).not.toBe(existingSkuM.id)

    // ProductTranslation traps: soft-deleted language -> 404, duplicate -> 422, recreate after soft-delete -> 201
    await request(app.getHttpServer())
      .post(`${apiPrefix}/product-translations`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({ productId: prodId, languageId: deletedLangId, name: 'Deleted Lang', description: 'Desc' })
      .expect(404)

    const transRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/product-translations`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({ productId: prodId, languageId: viLangId, name: 'Trap Vi', description: 'Desc' })
      .expect(201)
    const transId = (transRes.body as Envelope<TranslationPayload>).data.id

    const dupTransRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/product-translations`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({ productId: prodId, languageId: viLangId, name: 'Trap Vi Dup', description: 'Desc' })
      .expect(422)
    expect(JSON.stringify(dupTransRes.body as ErrorBody)).toContain('Error.ProductTranslationAlreadyExists')

    await request(app.getHttpServer())
      .delete(`${apiPrefix}/product-translations/${transId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(200)

    const recreatedTransRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/product-translations`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({ productId: prodId, languageId: viLangId, name: 'Trap Vi Recreated', description: 'Desc 2' })
      .expect(201)
    const recreatedTransId = (recreatedTransRes.body as Envelope<TranslationPayload>).data.id

    // Cascade soft-delete Product -> SKU -> ProductTranslation with shared timestamp
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/manage-product/products/${prodId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(200)

    const [dbProd, dbSkus, dbRecreatedTrans] = await Promise.all([
      prismaService.product.findUniqueOrThrow({ where: { id: prodId } }),
      prismaService.sKU.findMany({ where: { id: { in: [recreatedSkuM.id] } } }),
      prismaService.productTranslation.findUniqueOrThrow({ where: { id: recreatedTransId } }),
    ])
    expect(dbProd.deletedAt).not.toBeNull()
    expect(dbProd.deletedById).toBe(sellerAUserId)
    expect(dbSkus[0].deletedAt?.getTime()).toBe(dbProd.deletedAt?.getTime())
    expect(dbSkus[0].deletedById).toBe(sellerAUserId)
    expect(dbRecreatedTrans.deletedAt?.getTime()).toBe(dbProd.deletedAt?.getTime())
    expect(dbRecreatedTrans.deletedById).toBe(sellerAUserId)

    // Deleted product & translation return 404 everywhere
    await request(app.getHttpServer()).get(`${apiPrefix}/products/${prodId}`).expect(404)
    await request(app.getHttpServer())
      .get(`${apiPrefix}/manage-product/products/${prodId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(404)
    await request(app.getHttpServer())
      .get(`${apiPrefix}/product-translations/${recreatedTransId}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(404)
    await request(app.getHttpServer())
      .post(`${apiPrefix}/product-translations`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({ productId: prodId, languageId: enLangId, name: 'Orphan', description: 'Desc' })
      .expect(404)

    // Defense-in-depth: translation.deletedAt IS NULL under soft-deleted Product still returns 404
    const orphanProd = await prismaService.product.create({
      data: {
        name: `Orphan Prod ${runId}`,
        basePrice: 100000,
        virtualPrice: 120000,
        brandId: brandAId,
        images: [],
        variants: [],
        createdById: sellerAUserId,
        updatedById: sellerAUserId,
      },
    })
    createdProductIds.push(orphanProd.id)
    const orphanTrans = await prismaService.productTranslation.create({
      data: {
        productId: orphanProd.id,
        languageId: viLangId,
        name: 'Still Active Trans',
        description: 'Desc',
        createdById: sellerAUserId,
        updatedById: sellerAUserId,
      },
    })
    await prismaService.product.update({
      where: { id: orphanProd.id },
      data: { deletedAt: new Date(), deletedById: sellerAUserId },
    })
    await request(app.getHttpServer())
      .get(`${apiPrefix}/product-translations/${orphanTrans.id}`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .expect(404)
  })

  it('Case 4 (Break-it Concurrency): serializes 5 concurrent translation inserts (1x201 + 4x422) and 2 concurrent disjoint-variant PUTs via FOR UPDATE with 0 orphan SKUs', async () => {
    const prodRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/manage-product/products`)
      .set('Authorization', `Bearer ${sellerAToken}`)
      .send({
        name: `Concurrency Prod ${runId}`,
        publishedAt: pastIso,
        basePrice: 200000,
        virtualPrice: 250000,
        brandId: brandAId,
        images: ['https://cdn.example.com/conc.jpg'],
        categories: [catAId],
        variants: [],
        skus: [{ value: '', price: 200000, stock: 10, image: '' }],
      })
      .expect(201)
    const prodId = (prodRes.body as Envelope<ProductDetailPayload>).data.id
    createdProductIds.push(prodId)

    // 1. 5 concurrent POST /product-translations -> exactly 1x 201 and 4x 422
    const transResponses = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        request(app.getHttpServer())
          .post(`${apiPrefix}/product-translations`)
          .set('Authorization', `Bearer ${sellerAToken}`)
          .send({
            productId: prodId,
            languageId: viLangId,
            name: `Concurrent Trans ${idx}`,
            description: `Desc ${idx}`,
          }),
      ),
    )

    expect(transResponses.filter((r) => r.status === 201)).toHaveLength(1)
    expect(transResponses.filter((r) => r.status === 422)).toHaveLength(4)

    const activeTransCount = await prismaService.productTranslation.count({
      where: { productId: prodId, languageId: viLangId, deletedAt: null },
    })
    expect(activeTransCount).toBe(1)

    // 2. 2 concurrent PUTs switching to 2 completely disjoint variant structures (Write Skew test)
    const payloadColor = {
      name: `Concurrency Color ${runId}`,
      publishedAt: pastIso,
      basePrice: 200000,
      virtualPrice: 250000,
      brandId: brandAId,
      images: ['https://cdn.example.com/color.jpg'],
      categories: [catAId],
      variants: [{ value: 'Color', options: ['Red', 'Blue'] }],
      skus: [
        { value: 'Red', price: 200000, stock: 5, image: '' },
        { value: 'Blue', price: 210000, stock: 6, image: '' },
      ],
    }

    const payloadSize = {
      name: `Concurrency Size ${runId}`,
      publishedAt: pastIso,
      basePrice: 220000,
      virtualPrice: 260000,
      brandId: brandAId,
      images: ['https://cdn.example.com/size.jpg'],
      categories: [catAId],
      variants: [{ value: 'Size', options: ['S', 'M', 'L'] }],
      skus: [
        { value: 'S', price: 220000, stock: 4, image: '' },
        { value: 'M', price: 230000, stock: 5, image: '' },
        { value: 'L', price: 240000, stock: 6, image: '' },
      ],
    }

    const [putRes1, putRes2] = await Promise.all([
      request(app.getHttpServer())
        .put(`${apiPrefix}/manage-product/products/${prodId}`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .send(payloadColor),
      request(app.getHttpServer())
        .put(`${apiPrefix}/manage-product/products/${prodId}`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .send(payloadSize),
    ])

    expect(putRes1.status).toBe(200)
    expect(putRes2.status).toBe(200)

    const [finalProduct, finalActiveSkus] = await Promise.all([
      prismaService.product.findUniqueOrThrow({ where: { id: prodId } }),
      prismaService.sKU.findMany({ where: { productId: prodId, deletedAt: null }, orderBy: { id: 'asc' } }),
    ])

    const expectedSkuValues = generateSKUs(finalProduct.variants).sort()
    const actualSkuValues = finalActiveSkus.map((s) => s.value).sort()
    expect(actualSkuValues).toEqual(expectedSkuValues)
  })
})
