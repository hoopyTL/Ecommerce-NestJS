import { INestApplication } from '@nestjs/common'
import { DiscoveryModule, DiscoveryService, MetadataScanner } from '@nestjs/core'
import { Test, TestingModule } from '@nestjs/testing'
import { UserStatus } from '@prisma/client'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from 'src/app.module'
import { MAX_INT4 } from 'src/modules/cart/cart.model'
import { envConfig } from 'src/shared/config/env.config'
import { HashingService } from 'src/shared/services/hashing.service'
import { PrismaService } from 'src/shared/services/prisma.service'
import { TokenService } from 'src/shared/services/token.service'
import { collectProtectedRoutes, syncPermissions } from '../scripts/sync-permissions'

interface Envelope<T> {
  statusCode: number
  message: string
  data: T
}

interface CartItemPayload {
  id: number
  quantity: number
  skuId: number
  userId: number
  createdAt: string
  updatedAt: string
}

interface CartTranslationPayload {
  id: number
  productId: number
  languageId: string
  name: string
  description: string
}

interface CartItemDetailPayload extends CartItemPayload {
  sku: {
    id: number
    value: string
    price: number
    stock: number
    image: string
    productId: number
    product: {
      id: number
      name: string
      publishedAt: string | null
      productTranslations: CartTranslationPayload[]
    }
  }
}

interface CartGroupPayload {
  shop: Record<string, unknown> & {
    id: number
    name: string
    avatar: string | null
  }
  cartItems: CartItemDetailPayload[]
}

interface GetCartPayload {
  data: CartGroupPayload[]
  totalItems: number
  page: number
  limit: number
  totalPages: number
}

interface DeleteCartPayload {
  deletedCount: number
}

interface ErrorBody {
  statusCode: number
  message: string | string[]
  errors?: Array<{ field: string; message: string }>
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

describe('CartModule (e2e)', () => {
  const runId = `cart_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const apiPrefix = `/${envConfig.API_PREFIX.replace(/^\/+|\/+$/g, '')}`
  const cartUrl = `${apiPrefix}/cart`
  const cartBuyerRoleName = `__TEST_CART_BUYER_${runId}`
  const noCartRoleName = `__TEST_NO_CART_${runId}`

  const pastDate = new Date(Date.now() - 60_000)
  const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000)

  let app: INestApplication<App>
  let prismaService: PrismaService
  let hashingService: HashingService
  let tokenService: TokenService

  let sellerAId: number
  let sellerBId: number
  let buyer1Id: number
  let buyer2Id: number
  let noCartUserId: number

  let sellerAToken: string
  let buyer1Token: string
  let buyer2Token: string
  let noCartToken: string

  let brandId: number

  // Shop A - Main public multi-SKU product (3 SKUs of the same Product)
  let skuAId: number
  let skuBId: number
  let skuCId: number

  // Shop A - Second public product (for DifferentProductSKU guard)
  let skuOtherProductId: number

  // Shop A - Edge-case products & SKUs
  let skuDraftId: number
  let skuScheduledId: number
  let skuZeroStockId: number
  let productToSoftDeleteId: number
  let skuOfSoftDeletedProductId: number
  let skuToSoftDeleteId: number
  let skuActiveSiblingId: number
  let productToUnpublishLaterId: number
  let skuToUnpublishLaterId: number
  let productToSoftDeleteLaterId: number
  let skuToSoftDeleteLaterId: number

  // Shop A - Dedicated concurrency SKUs (same Product for swap / shared target / double-click)
  let skuConcPostId: number
  let skuConcSwapAId: number
  let skuConcSwapBId: number
  let skuConcSharedCId: number

  // Shop B - Public product
  let skuShopBId: number

  const createdRoleIds: number[] = []
  const createdUserIds: number[] = []
  const createdLanguageIds: string[] = []
  const createdBrandIds: number[] = []
  const createdProductIds: number[] = []

  const createProductWithSkus = async (params: {
    ownerId: number
    name: string
    publishedAt: Date | null
    skus: Array<{ value: string; price: number; stock: number }>
    translations?: Array<{ languageId: string; name: string; description: string }>
  }) => {
    const product = await prismaService.product.create({
      data: {
        name: params.name,
        publishedAt: params.publishedAt,
        basePrice: params.skus[0].price,
        virtualPrice: params.skus[0].price + 20_000,
        brandId,
        images: ['https://cdn.example.com/product.png'],
        variants: [{ value: 'Option', options: params.skus.map((s) => s.value) }],
        createdById: params.ownerId,
        updatedById: params.ownerId,
        skus: {
          create: params.skus.map((sku) => ({
            value: sku.value,
            price: sku.price,
            stock: sku.stock,
            image: 'https://cdn.example.com/sku.png',
            createdById: params.ownerId,
            updatedById: params.ownerId,
          })),
        },
        ...(params.translations
          ? {
              productTranslations: {
                create: params.translations.map((t) => ({
                  languageId: t.languageId,
                  name: t.name,
                  description: t.description,
                  createdById: params.ownerId,
                  updatedById: params.ownerId,
                })),
              },
            }
          : {}),
      },
      include: {
        skus: { orderBy: { id: 'asc' } },
      },
    })

    createdProductIds.push(product.id)
    return product
  }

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

    const [hashedPassword, cartPermissions] = await Promise.all([
      hashingService.hash('CartTest@123'),
      prismaService.permission.findMany({
        where: { module: 'CART', deletedAt: null },
        select: { id: true },
      }),
    ])

    expect(cartPermissions).toHaveLength(4)

    // Strictly isolated temp roles per runId — never mutate system CLIENT/SELLER roles
    const [cartBuyerRole, noCartRole] = await Promise.all([
      prismaService.role.create({
        data: {
          name: cartBuyerRoleName,
          description: 'Isolated cart buyer role for e2e tests',
          isActive: true,
          permissions: {
            connect: cartPermissions.map((p) => ({ id: p.id })),
          },
        },
      }),
      prismaService.role.create({
        data: {
          name: noCartRoleName,
          description: 'Isolated zero-permission role for cart e2e tests',
          isActive: true,
        },
      }),
    ])
    createdRoleIds.push(cartBuyerRole.id, noCartRole.id)

    const [sellerA, sellerB, buyer1, buyer2, noCartUser] = await Promise.all([
      prismaService.user.create({
        data: {
          email: `cart-seller-a-${runId}@example.com`,
          name: `Shop Alpha ${runId}`,
          avatar: 'https://cdn.example.com/shop-alpha.png',
          password: hashedPassword,
          phoneNumber: '0902000001',
          status: UserStatus.ACTIVE,
          roleId: cartBuyerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `cart-seller-b-${runId}@example.com`,
          name: `Shop Beta ${runId}`,
          avatar: 'https://cdn.example.com/shop-beta.png',
          password: hashedPassword,
          phoneNumber: '0902000002',
          status: UserStatus.ACTIVE,
          roleId: cartBuyerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `cart-buyer-1-${runId}@example.com`,
          name: `Buyer One ${runId}`,
          password: hashedPassword,
          phoneNumber: '0902000003',
          status: UserStatus.ACTIVE,
          roleId: cartBuyerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `cart-buyer-2-${runId}@example.com`,
          name: `Buyer Two ${runId}`,
          password: hashedPassword,
          phoneNumber: '0902000004',
          status: UserStatus.ACTIVE,
          roleId: cartBuyerRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `cart-no-perm-${runId}@example.com`,
          name: `No Cart User ${runId}`,
          password: hashedPassword,
          phoneNumber: '0902000005',
          status: UserStatus.ACTIVE,
          roleId: noCartRole.id,
        },
      }),
    ])

    sellerAId = sellerA.id
    sellerBId = sellerB.id
    buyer1Id = buyer1.id
    buyer2Id = buyer2.id
    noCartUserId = noCartUser.id
    createdUserIds.push(sellerAId, sellerBId, buyer1Id, buyer2Id, noCartUserId)
    ;[sellerAToken, buyer1Token, buyer2Token, noCartToken] = await Promise.all([
      tokenService.signAccessToken({
        userId: sellerAId,
        deviceId: 1,
        roleId: cartBuyerRole.id,
        roleName: cartBuyerRole.name,
      }),
      tokenService.signAccessToken({
        userId: buyer1Id,
        deviceId: 1,
        roleId: cartBuyerRole.id,
        roleName: cartBuyerRole.name,
      }),
      tokenService.signAccessToken({
        userId: buyer2Id,
        deviceId: 1,
        roleId: cartBuyerRole.id,
        roleName: cartBuyerRole.name,
      }),
      tokenService.signAccessToken({
        userId: noCartUserId,
        deviceId: 1,
        roleId: noCartRole.id,
        roleName: noCartRole.name,
      }),
    ])

    for (const lang of [
      { id: 'vi', name: 'Vietnamese' },
      { id: 'en', name: 'English' },
    ]) {
      const existing = await prismaService.language.findUnique({ where: { id: lang.id } })
      if (!existing) {
        await prismaService.language.create({
          data: { id: lang.id, name: lang.name, createdById: sellerAId, updatedById: sellerAId },
        })
        createdLanguageIds.push(lang.id)
      }
    }

    const brand = await prismaService.brand.create({
      data: {
        name: `Cart Brand ${runId}`,
        logo: 'https://cdn.example.com/cart-brand.png',
        createdById: sellerAId,
        updatedById: sellerAId,
      },
    })
    brandId = brand.id
    createdBrandIds.push(brandId)

    const [
      productA1,
      productA2,
      productADraft,
      productAScheduled,
      productAZeroStock,
      productASoftDelete,
      productASoftDeleteSku,
      productAUnpublishLater,
      productASoftDeleteLater,
      productAConcurrency,
      productB1,
    ] = await Promise.all([
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Shop A Tee ${runId}`,
        publishedAt: pastDate,
        skus: [
          { value: 'Red-M', price: 150_000, stock: 10 },
          { value: 'Blue-M', price: 155_000, stock: 10 },
          { value: 'Green-M', price: 160_000, stock: 10 },
        ],
        translations: [
          { languageId: 'vi', name: `Ao Thun Shop A ${runId}`, description: 'Mo ta tieng Viet' },
          { languageId: 'en', name: `Shop A T-Shirt ${runId}`, description: 'English description' },
        ],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Shop A Hat ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'Black', price: 90_000, stock: 10 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Shop A Draft ${runId}`,
        publishedAt: null,
        skus: [{ value: 'Draft-1', price: 100_000, stock: 5 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Shop A Scheduled ${runId}`,
        publishedAt: futureDate,
        skus: [{ value: 'Future-1', price: 100_000, stock: 5 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Shop A Zero Stock ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'Out-1', price: 100_000, stock: 0 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Shop A Deleted Product ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'ProdDel-1', price: 100_000, stock: 5 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Shop A SoftDelete SKU Switch ${runId}`,
        publishedAt: pastDate,
        skus: [
          { value: 'Old-Variant', price: 110_000, stock: 5 },
          { value: 'New-Variant', price: 115_000, stock: 5 },
        ],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Shop A Unpublish Later ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'Unpub-1', price: 120_000, stock: 5 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Shop A SoftDelete Later ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'Zombie-1', price: 130_000, stock: 5 }],
      }),
      createProductWithSkus({
        ownerId: sellerAId,
        name: `Shop A Concurrency ${runId}`,
        publishedAt: pastDate,
        skus: [
          { value: 'Conc-Post', price: 100_000, stock: 5 },
          { value: 'Conc-Swap-A', price: 100_000, stock: 10 },
          { value: 'Conc-Swap-B', price: 100_000, stock: 10 },
          { value: 'Conc-Shared-C', price: 100_000, stock: 10 },
        ],
      }),
      createProductWithSkus({
        ownerId: sellerBId,
        name: `Shop B Sneaker ${runId}`,
        publishedAt: pastDate,
        skus: [{ value: 'Size-42', price: 500_000, stock: 10 }],
        translations: [
          { languageId: 'vi', name: `Giay Shop B ${runId}`, description: 'Mo ta Giay VI' },
          { languageId: 'en', name: `Shop B Sneaker EN ${runId}`, description: 'Sneaker EN desc' },
        ],
      }),
    ])

    skuAId = productA1.skus[0].id
    skuBId = productA1.skus[1].id
    skuCId = productA1.skus[2].id
    skuOtherProductId = productA2.skus[0].id
    skuDraftId = productADraft.skus[0].id
    skuScheduledId = productAScheduled.skus[0].id
    skuZeroStockId = productAZeroStock.skus[0].id

    productToSoftDeleteId = productASoftDelete.id
    skuOfSoftDeletedProductId = productASoftDelete.skus[0].id

    skuToSoftDeleteId = productASoftDeleteSku.skus[0].id
    skuActiveSiblingId = productASoftDeleteSku.skus[1].id

    productToUnpublishLaterId = productAUnpublishLater.id
    skuToUnpublishLaterId = productAUnpublishLater.skus[0].id

    productToSoftDeleteLaterId = productASoftDeleteLater.id
    skuToSoftDeleteLaterId = productASoftDeleteLater.skus[0].id

    skuConcPostId = productAConcurrency.skus[0].id
    skuConcSwapAId = productAConcurrency.skus[1].id
    skuConcSwapBId = productAConcurrency.skus[2].id
    skuConcSharedCId = productAConcurrency.skus[3].id

    skuShopBId = productB1.skus[0].id
  })

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prismaService.cartItem.deleteMany({
        where: { userId: { in: createdUserIds } },
      })
    }
    if (createdProductIds.length > 0) {
      await prismaService.product.deleteMany({
        where: { id: { in: createdProductIds } },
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
    if (createdRoleIds.length > 0) {
      await prismaService.role.deleteMany({
        where: { id: { in: createdRoleIds } },
      })
    }
    await app.close()
  })

  describe('Group 1: Happy path, shop-level pagination, i18n, overstock reduction, auto-merge, and bulk delete', () => {
    let cartItemAId: number
    let cartItemBId: number
    let cartItemShopBId: number

    it('returns empty pagination metadata when cart is empty', async () => {
      const res = await request(app.getHttpServer())
        .get(cartUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)

      const body = res.body as Envelope<GetCartPayload>
      expect(body.data).toEqual({
        data: [],
        totalItems: 0,
        page: 1,
        limit: 10,
        totalPages: 0,
      })
    })

    it('adds SKUs across two shops and accumulates quantity on duplicate POST /cart', async () => {
      const resA1 = await request(app.getHttpServer())
        .post(cartUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ skuId: skuAId, quantity: 1 })
        .expect(201)
      cartItemAId = (resA1.body as Envelope<CartItemPayload>).data.id

      await delay(25)

      const resB1 = await request(app.getHttpServer())
        .post(cartUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ skuId: skuBId, quantity: 1 })
        .expect(201)
      cartItemBId = (resB1.body as Envelope<CartItemPayload>).data.id

      await delay(25)

      const resShopB = await request(app.getHttpServer())
        .post(cartUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ skuId: skuShopBId, quantity: 1 })
        .expect(201)
      cartItemShopBId = (resShopB.body as Envelope<CartItemPayload>).data.id

      await delay(25)

      // Accumulate same SKU on Shop A -> updates same row instead of creating duplicate
      const resA2 = await request(app.getHttpServer())
        .post(cartUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ skuId: skuAId, quantity: 2 })
        .expect(201)

      const accumulated = (resA2.body as Envelope<CartItemPayload>).data
      expect(accumulated.id).toBe(cartItemAId)
      expect(accumulated.quantity).toBe(3)

      const countForSkuA = await prismaService.cartItem.count({
        where: { userId: buyer1Id, skuId: skuAId },
      })
      expect(countForSkuA).toBe(1)
    })

    it('paginates strictly by Shop without splitting items, strips shop PII, filters i18n, preserves totalItems when page > totalPages, and promotes updated Shop to page 1', async () => {
      const page1Res = await request(app.getHttpServer())
        .get(`${cartUrl}?page=1&limit=1&lang=vi`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)

      const page1 = (page1Res.body as Envelope<GetCartPayload>).data
      expect(page1.totalItems).toBe(2)
      expect(page1.totalPages).toBe(2)
      expect(page1.data).toHaveLength(1)
      // Shop A was most recently updated (resA2) -> must appear on page 1 with BOTH SKUs intact
      expect(page1.data[0].shop.id).toBe(sellerAId)
      expect(page1.data[0].cartItems).toHaveLength(2)
      expect(Object.keys(page1.data[0].shop).sort()).toEqual(['avatar', 'id', 'name'])
      expect(page1.data[0].shop).not.toHaveProperty('email')
      expect(page1.data[0].shop).not.toHaveProperty('password')
      expect(page1.data[0].shop).not.toHaveProperty('phoneNumber')
      expect(page1.data[0].shop).not.toHaveProperty('totpSecret')
      expect(page1.data[0].cartItems[0].sku.product.productTranslations).toHaveLength(1)
      expect(page1.data[0].cartItems[0].sku.product.productTranslations[0].languageId).toBe('vi')

      const page2Res = await request(app.getHttpServer())
        .get(`${cartUrl}?page=2&limit=1&lang=vi`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)
      const page2 = (page2Res.body as Envelope<GetCartPayload>).data
      expect(page2.totalItems).toBe(2)
      expect(page2.totalPages).toBe(2)
      expect(page2.data).toHaveLength(1)
      expect(page2.data[0].shop.id).toBe(sellerBId)

      // page > totalPages must keep accurate totalItems & totalPages (not drop to 0)
      const overflowPageRes = await request(app.getHttpServer())
        .get(`${cartUrl}?page=99&limit=1`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)
      const overflowPage = (overflowPageRes.body as Envelope<GetCartPayload>).data
      expect(overflowPage).toEqual({
        data: [],
        totalItems: 2,
        page: 99,
        limit: 1,
        totalPages: 2,
      })

      // lang=all returns all active translations
      const allLangRes = await request(app.getHttpServer())
        .get(`${cartUrl}?page=1&limit=10&lang=all`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)
      const allLang = (allLangRes.body as Envelope<GetCartPayload>).data
      expect(allLang.data[0].cartItems[0].sku.product.productTranslations.map((t) => t.languageId).sort()).toEqual([
        'en',
        'vi',
      ])

      // Promote Shop B (currently on page 2) by updating its CartItem -> must jump to page 1
      await delay(30)
      await request(app.getHttpServer())
        .put(`${cartUrl}/${cartItemShopBId}`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ skuId: skuShopBId, quantity: 2 })
        .expect(200)

      const promotedPage1Res = await request(app.getHttpServer())
        .get(`${cartUrl}?page=1&limit=1`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)
      const promotedPage1 = (promotedPage1Res.body as Envelope<GetCartPayload>).data
      expect(promotedPage1.data[0].shop.id).toBe(sellerBId)
    })

    it('keeps overstocked item visible on GET /cart and allows reducing quantity to <= stock via PUT', async () => {
      // cartItemA currently has quantity 3; lower SKU stock to 2
      await prismaService.sKU.update({ where: { id: skuAId }, data: { stock: 2 } })

      try {
        const listRes = await request(app.getHttpServer())
          .get(`${cartUrl}?page=1&limit=10`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .expect(200)
        const shopAGroup = (listRes.body as Envelope<GetCartPayload>).data.data.find((g) => g.shop.id === sellerAId)
        const itemA = shopAGroup?.cartItems.find((item) => item.id === cartItemAId)
        expect(itemA?.quantity).toBe(3)
        expect(itemA?.sku.stock).toBe(2)

        // Trying to keep/set quantity > stock (3 > 2) fails with 400 Error.InvalidQuantity
        const failRes = await request(app.getHttpServer())
          .put(`${cartUrl}/${cartItemAId}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuAId, quantity: 3 })
          .expect(400)
        expect((failRes.body as ErrorBody).message).toBe('Error.InvalidQuantity')

        // Reducing quantity to 2 <= stock (2) succeeds
        const okRes = await request(app.getHttpServer())
          .put(`${cartUrl}/${cartItemAId}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuAId, quantity: 2 })
          .expect(200)
        expect((okRes.body as Envelope<CartItemPayload>).data.quantity).toBe(2)
      } finally {
        await prismaService.sKU.update({ where: { id: skuAId }, data: { stock: 10 } })
      }
    })

    it('auto-merges cartItemA into existing cartItemB of the same Product and deletes old row', async () => {
      // cartItemA (skuA, qty 2) switches to skuB (existing cartItemB qty 1, stock 10) with quantity 2 -> merged qty = 3
      const mergeRes = await request(app.getHttpServer())
        .put(`${cartUrl}/${cartItemAId}`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ skuId: skuBId, quantity: 2 })
        .expect(200)

      const merged = (mergeRes.body as Envelope<CartItemPayload>).data
      expect(merged.id).toBe(cartItemBId)
      expect(merged.skuId).toBe(skuBId)
      expect(merged.quantity).toBe(3)

      const [oldRow, targetRow] = await Promise.all([
        prismaService.cartItem.findUnique({ where: { id: cartItemAId } }),
        prismaService.cartItem.findUnique({ where: { id: cartItemBId } }),
      ])
      expect(oldRow).toBeNull()
      expect(targetRow?.quantity).toBe(3)
    })

    it('deduplicates repeated IDs on POST /cart/delete and returns 200 OK with deletedCount', async () => {
      const delRes = await request(app.getHttpServer())
        .post(`${cartUrl}/delete`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ cartItemIds: [cartItemBId, cartItemBId] })
        .expect(200)

      expect((delRes.body as Envelope<DeleteCartPayload>).data).toEqual({ deletedCount: 1 })
      expect(await prismaService.cartItem.findUnique({ where: { id: cartItemBId } })).toBeNull()
    })
  })

  describe('Group 2: Auth, RBAC, BOLA/IDOR, anti-self-purchase, same-product guard, and validation', () => {
    let buyer1ItemId: number

    beforeAll(async () => {
      const created = await prismaService.cartItem.create({
        data: { userId: buyer1Id, skuId: skuCId, quantity: 1 },
      })
      buyer1ItemId = created.id
    })

    afterAll(async () => {
      await prismaService.cartItem.deleteMany({
        where: { userId: { in: [buyer1Id, buyer2Id, sellerAId] } },
      })
    })

    it('rejects unauthenticated requests with 401 on all 4 cart routes', async () => {
      await request(app.getHttpServer()).get(cartUrl).expect(401)
      await request(app.getHttpServer()).post(cartUrl).send({ skuId: skuAId, quantity: 1 }).expect(401)
      await request(app.getHttpServer())
        .put(`${cartUrl}/${buyer1ItemId}`)
        .send({ skuId: skuCId, quantity: 2 })
        .expect(401)
      await request(app.getHttpServer())
        .post(`${cartUrl}/delete`)
        .send({ cartItemIds: [buyer1ItemId] })
        .expect(401)
    })

    it('rejects authenticated users without CART permissions with 403 Error.Forbidden', async () => {
      const getRes = await request(app.getHttpServer())
        .get(cartUrl)
        .set('Authorization', `Bearer ${noCartToken}`)
        .expect(403)
      expect((getRes.body as ErrorBody).message).toBe('Error.Forbidden')

      const postRes = await request(app.getHttpServer())
        .post(cartUrl)
        .set('Authorization', `Bearer ${noCartToken}`)
        .send({ skuId: skuAId, quantity: 1 })
        .expect(403)
      expect((postRes.body as ErrorBody).message).toBe('Error.Forbidden')

      const putRes = await request(app.getHttpServer())
        .put(`${cartUrl}/${buyer1ItemId}`)
        .set('Authorization', `Bearer ${noCartToken}`)
        .send({ skuId: skuCId, quantity: 2 })
        .expect(403)
      expect((putRes.body as ErrorBody).message).toBe('Error.Forbidden')

      const delRes = await request(app.getHttpServer())
        .post(`${cartUrl}/delete`)
        .set('Authorization', `Bearer ${noCartToken}`)
        .send({ cartItemIds: [buyer1ItemId] })
        .expect(403)
      expect((delRes.body as ErrorBody).message).toBe('Error.Forbidden')
    })

    it('enforces BOLA ownership-first on PUT (404 even with nonexistent skuId) and scopes POST /cart/delete to userId', async () => {
      const putRes = await request(app.getHttpServer())
        .put(`${cartUrl}/${buyer1ItemId}`)
        .set('Authorization', `Bearer ${buyer2Token}`)
        .send({ skuId: 999_999_999, quantity: 1 })
        .expect(404)
      expect((putRes.body as ErrorBody).message).toBe('Error.NotFoundCartItem')

      const delRes = await request(app.getHttpServer())
        .post(`${cartUrl}/delete`)
        .set('Authorization', `Bearer ${buyer2Token}`)
        .send({ cartItemIds: [buyer1ItemId] })
        .expect(200)
      expect((delRes.body as Envelope<DeleteCartPayload>).data).toEqual({ deletedCount: 0 })

      const intact = await prismaService.cartItem.findUnique({ where: { id: buyer1ItemId } })
      expect(intact).not.toBeNull()
    })

    it('blocks Seller from adding or updating own product SKU (400 Error.CannotAddOwnProductToCart) while allowing other shop SKUs', async () => {
      const ownPostRes = await request(app.getHttpServer())
        .post(cartUrl)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .send({ skuId: skuAId, quantity: 1 })
        .expect(400)
      expect((ownPostRes.body as ErrorBody).message).toBe('Error.CannotAddOwnProductToCart')

      // Seed a pre-existing CartItem on Seller A's own product to exercise PUT anti-self-purchase path
      const ownCartItem = await prismaService.cartItem.create({
        data: { userId: sellerAId, skuId: skuAId, quantity: 1 },
      })
      const ownPutRes = await request(app.getHttpServer())
        .put(`${cartUrl}/${ownCartItem.id}`)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .send({ skuId: skuBId, quantity: 1 })
        .expect(400)
      expect((ownPutRes.body as ErrorBody).message).toBe('Error.CannotAddOwnProductToCart')

      // Seller A CAN add Seller B's SKU
      const otherShopRes = await request(app.getHttpServer())
        .post(cartUrl)
        .set('Authorization', `Bearer ${sellerAToken}`)
        .send({ skuId: skuShopBId, quantity: 1 })
        .expect(201)
      expect((otherShopRes.body as Envelope<CartItemPayload>).data.skuId).toBe(skuShopBId)
    })

    it('blocks switching to a SKU of another Product with 400 Error.DifferentProductSKU without mutating DB', async () => {
      const res = await request(app.getHttpServer())
        .put(`${cartUrl}/${buyer1ItemId}`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ skuId: skuOtherProductId, quantity: 2 })
        .expect(400)
      expect((res.body as ErrorBody).message).toBe('Error.DifferentProductSKU')

      const unchanged = await prismaService.cartItem.findUniqueOrThrow({ where: { id: buyer1ItemId } })
      expect(unchanged.skuId).toBe(skuCId)
      expect(unchanged.quantity).toBe(1)
    })

    it('rejects overflow pagination, non-positive/float/INT4-overflow values, empty delete array, and extra strict fields with 400', async () => {
      await request(app.getHttpServer())
        .get(`${cartUrl}?page=999999999999&limit=10`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(400)

      for (const badBody of [
        { skuId: skuAId, quantity: 0 },
        { skuId: skuAId, quantity: -1 },
        { skuId: skuAId, quantity: 1.5 },
        { skuId: 0, quantity: 1 },
        { skuId: MAX_INT4 + 1, quantity: 1 },
        { skuId: skuAId, quantity: 1, extraField: true },
      ]) {
        await request(app.getHttpServer())
          .post(cartUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send(badBody)
          .expect(400)
      }

      await request(app.getHttpServer())
        .post(`${cartUrl}/delete`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ cartItemIds: [] })
        .expect(400)

      await request(app.getHttpServer())
        .post(`${cartUrl}/delete`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ cartItemIds: [buyer1ItemId], extraField: true })
        .expect(400)
    })
  })

  describe('Group 3: Soft-delete, unpublished/scheduled visibility, out-of-stock, zombie cleanup, and merge rollback', () => {
    beforeAll(async () => {
      await prismaService.cartItem.deleteMany({ where: { userId: buyer1Id } })
      // Soft-delete Product directly while keeping SKU.deletedAt === null to test Error.NotFoundProduct
      await prismaService.product.update({
        where: { id: productToSoftDeleteId },
        data: { deletedAt: new Date() },
      })
    })

    afterAll(async () => {
      await prismaService.cartItem.deleteMany({ where: { userId: buyer1Id } })
      await prismaService.sKU.update({ where: { id: skuShopBId }, data: { stock: 10 } })
      await prismaService.sKU.update({ where: { id: skuBId }, data: { stock: 10 } })
    })

    it('rejects soft-deleted SKU, soft-deleted/draft/scheduled Product, and zero-stock SKU on POST and PUT', async () => {
      const existingItem = await prismaService.cartItem.create({
        data: { userId: buyer1Id, skuId: skuAId, quantity: 1 },
      })

      try {
        // Nonexistent SKU -> 404 Error.NotFoundSKU
        const missingPost = await request(app.getHttpServer())
          .post(cartUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: 999_999_999, quantity: 1 })
          .expect(404)
        expect((missingPost.body as ErrorBody).message).toBe('Error.NotFoundSKU')

        const missingPut = await request(app.getHttpServer())
          .put(`${cartUrl}/${existingItem.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: 999_999_999, quantity: 1 })
          .expect(404)
        expect((missingPut.body as ErrorBody).message).toBe('Error.NotFoundSKU')

        // Direct soft-deleted Product (SKU.deletedAt === null) -> 404 Error.NotFoundProduct
        const delProdPost = await request(app.getHttpServer())
          .post(cartUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuOfSoftDeletedProductId, quantity: 1 })
          .expect(404)
        expect((delProdPost.body as ErrorBody).message).toBe('Error.NotFoundProduct')

        const delProdPut = await request(app.getHttpServer())
          .put(`${cartUrl}/${existingItem.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuOfSoftDeletedProductId, quantity: 1 })
          .expect(404)
        expect((delProdPut.body as ErrorBody).message).toBe('Error.NotFoundProduct')

        // Draft Product -> 404 Error.NotFoundProduct
        const draftPost = await request(app.getHttpServer())
          .post(cartUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuDraftId, quantity: 1 })
          .expect(404)
        expect((draftPost.body as ErrorBody).message).toBe('Error.NotFoundProduct')

        const draftPut = await request(app.getHttpServer())
          .put(`${cartUrl}/${existingItem.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuDraftId, quantity: 1 })
          .expect(404)
        expect((draftPut.body as ErrorBody).message).toBe('Error.NotFoundProduct')

        // Future scheduled Product -> 404 Error.NotFoundProduct
        const schedPost = await request(app.getHttpServer())
          .post(cartUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuScheduledId, quantity: 1 })
          .expect(404)
        expect((schedPost.body as ErrorBody).message).toBe('Error.NotFoundProduct')

        const schedPut = await request(app.getHttpServer())
          .put(`${cartUrl}/${existingItem.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuScheduledId, quantity: 1 })
          .expect(404)
        expect((schedPut.body as ErrorBody).message).toBe('Error.NotFoundProduct')

        // Out-of-stock SKU (stock = 0) -> 400 Error.OutOfStockSKU
        const oosPost = await request(app.getHttpServer())
          .post(cartUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuZeroStockId, quantity: 1 })
          .expect(400)
        expect((oosPost.body as ErrorBody).message).toBe('Error.OutOfStockSKU')

        const oosItem = await prismaService.cartItem.create({
          data: { userId: buyer1Id, skuId: skuZeroStockId, quantity: 1 },
        })
        const oosPut = await request(app.getHttpServer())
          .put(`${cartUrl}/${oosItem.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuZeroStockId, quantity: 1 })
          .expect(400)
        expect((oosPut.body as ErrorBody).message).toBe('Error.OutOfStockSKU')
      } finally {
        await prismaService.cartItem.deleteMany({ where: { userId: buyer1Id } })
      }
    })

    it('allows switching away from a soft-deleted old SKU to an active SKU of the same Product', async () => {
      const addRes = await request(app.getHttpServer())
        .post(cartUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ skuId: skuToSoftDeleteId, quantity: 1 })
        .expect(201)
      const cartItemId = (addRes.body as Envelope<CartItemPayload>).data.id

      // Seller soft-deletes old SKU only; sibling SKU of same Product stays active
      await prismaService.sKU.update({
        where: { id: skuToSoftDeleteId },
        data: { deletedAt: new Date() },
      })

      // Direct POST with the now soft-deleted SKU returns 404 Error.NotFoundSKU
      const postSoftDeleted = await request(app.getHttpServer())
        .post(cartUrl)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ skuId: skuToSoftDeleteId, quantity: 1 })
        .expect(404)
      expect((postSoftDeleted.body as ErrorBody).message).toBe('Error.NotFoundSKU')

      // Switching away to active sibling SKU of the SAME Product succeeds (200 OK)
      const switchRes = await request(app.getHttpServer())
        .put(`${cartUrl}/${cartItemId}`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ skuId: skuActiveSiblingId, quantity: 2 })
        .expect(200)

      const switched = (switchRes.body as Envelope<CartItemPayload>).data
      expect(switched.id).toBe(cartItemId)
      expect(switched.skuId).toBe(skuActiveSiblingId)
      expect(switched.quantity).toBe(2)

      await prismaService.cartItem.deleteMany({ where: { userId: buyer1Id } })
    })

    it('hides soft-deleted and unpublished products on GET /cart, keeps stock=0 visible, and still deletes zombie rows', async () => {
      const [resZombie, resUnpub] = await Promise.all([
        request(app.getHttpServer())
          .post(cartUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuToSoftDeleteLaterId, quantity: 1 })
          .expect(201),
        request(app.getHttpServer())
          .post(cartUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuToUnpublishLaterId, quantity: 1 })
          .expect(201),
        request(app.getHttpServer())
          .post(cartUrl)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuShopBId, quantity: 1 })
          .expect(201),
      ])

      const zombieCartItemId = (resZombie.body as Envelope<CartItemPayload>).data.id
      const unpubCartItemId = (resUnpub.body as Envelope<CartItemPayload>).data.id

      // Seller soft-deletes 1 product, unpublishes 1 product, and sets Shop B SKU stock to 0
      await Promise.all([
        prismaService.product.update({
          where: { id: productToSoftDeleteLaterId },
          data: { deletedAt: new Date() },
        }),
        prismaService.product.update({
          where: { id: productToUnpublishLaterId },
          data: { publishedAt: null },
        }),
        prismaService.sKU.update({
          where: { id: skuShopBId },
          data: { stock: 0 },
        }),
      ])

      const listRes = await request(app.getHttpServer())
        .get(`${cartUrl}?page=1&limit=10`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .expect(200)
      const list = (listRes.body as Envelope<GetCartPayload>).data
      expect(list.totalItems).toBe(1)
      expect(list.totalPages).toBe(1)
      expect(list.data).toHaveLength(1)
      expect(list.data[0].shop.id).toBe(sellerBId)
      expect(list.data[0].cartItems).toHaveLength(1)
      expect(list.data[0].cartItems[0].sku.stock).toBe(0)

      // Buyer can still hard-delete zombie rows pointing to soft-deleted / unpublished products
      const delZombieRes = await request(app.getHttpServer())
        .post(`${cartUrl}/delete`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ cartItemIds: [zombieCartItemId, unpubCartItemId] })
        .expect(200)
      expect((delZombieRes.body as Envelope<DeleteCartPayload>).data).toEqual({ deletedCount: 2 })

      await prismaService.cartItem.deleteMany({ where: { userId: buyer1Id } })
      await prismaService.sKU.update({ where: { id: skuShopBId }, data: { stock: 10 } })
    })

    it('preserves both cart rows intact when Auto-Merge total exceeds target SKU stock', async () => {
      await prismaService.sKU.update({ where: { id: skuBId }, data: { stock: 5 } })

      const [rowA, rowB] = await Promise.all([
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuAId, quantity: 2 } }),
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuBId, quantity: 4 } }),
      ])

      // 4 + 2 = 6 > 5 -> must fail with 400 Error.InvalidQuantity and leave BOTH rows untouched
      const res = await request(app.getHttpServer())
        .put(`${cartUrl}/${rowA.id}`)
        .set('Authorization', `Bearer ${buyer1Token}`)
        .send({ skuId: skuBId, quantity: 2 })
        .expect(400)
      expect((res.body as ErrorBody).message).toBe('Error.InvalidQuantity')

      const [afterA, afterB] = await Promise.all([
        prismaService.cartItem.findUnique({ where: { id: rowA.id } }),
        prismaService.cartItem.findUnique({ where: { id: rowB.id } }),
      ])
      expect(afterA?.quantity).toBe(2)
      expect(afterB?.quantity).toBe(4)

      await prismaService.cartItem.deleteMany({ where: { userId: buyer1Id } })
      await prismaService.sKU.update({ where: { id: skuBId }, data: { stock: 10 } })
    })
  })

  describe('Group 4: Real PostgreSQL concurrency (Promise.all upsert, cross-swap, shared target, double-click)', () => {
    beforeEach(async () => {
      await prismaService.cartItem.deleteMany({ where: { userId: buyer1Id } })
    })

    afterAll(async () => {
      await prismaService.cartItem.deleteMany({ where: { userId: buyer1Id } })
    })

    it('serializes 5 parallel POST /cart requests (stock=5, qty=2) with 2x201, 3x400, zero 500/P2002, and final qty=4', async () => {
      const responses = await Promise.all(
        Array.from({ length: 5 }, () =>
          request(app.getHttpServer())
            .post(cartUrl)
            .set('Authorization', `Bearer ${buyer1Token}`)
            .send({ skuId: skuConcPostId, quantity: 2 }),
        ),
      )

      const statuses = responses.map((r) => r.status).sort((a, b) => a - b)
      expect(statuses).toEqual([201, 201, 400, 400, 400])

      const failedMessages = responses.filter((r) => r.status === 400).map((r) => (r.body as ErrorBody).message)
      expect(failedMessages).toEqual(['Error.InvalidQuantity', 'Error.InvalidQuantity', 'Error.InvalidQuantity'])

      const rows = await prismaService.cartItem.findMany({
        where: { userId: buyer1Id, skuId: skuConcPostId },
      })
      expect(rows).toHaveLength(1)
      expect(rows[0].quantity).toBe(4)
    })

    it('handles parallel cross-swap PUT A->B and PUT B->A without deadlock (0x 500/40P01)', async () => {
      const [rowA, rowB] = await Promise.all([
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuConcSwapAId, quantity: 1 } }),
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuConcSwapBId, quantity: 1 } }),
      ])

      const [res1, res2] = await Promise.all([
        request(app.getHttpServer())
          .put(`${cartUrl}/${rowA.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuConcSwapBId, quantity: 1 }),
        request(app.getHttpServer())
          .put(`${cartUrl}/${rowB.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuConcSwapAId, quantity: 1 }),
      ])

      expect([res1.status, res2.status]).toEqual([200, 200])

      const remaining = await prismaService.cartItem.findMany({
        where: { userId: buyer1Id, skuId: { in: [skuConcSwapAId, skuConcSwapBId] } },
      })
      expect(remaining).toHaveLength(1)
      expect(remaining[0].quantity).toBeLessThanOrEqual(10)
      expect(remaining[0].quantity).toBeGreaterThanOrEqual(1)
    })

    it('handles parallel PUT A->C and PUT B->C to a shared new SKU without P2002, auto-merging to qty=3', async () => {
      const [rowA, rowB] = await Promise.all([
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuConcSwapAId, quantity: 1 } }),
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuConcSwapBId, quantity: 1 } }),
      ])

      const [res1, res2] = await Promise.all([
        request(app.getHttpServer())
          .put(`${cartUrl}/${rowA.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuConcSharedCId, quantity: 2 }),
        request(app.getHttpServer())
          .put(`${cartUrl}/${rowB.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuConcSharedCId, quantity: 1 }),
      ])

      expect([res1.status, res2.status]).toEqual([200, 200])

      const remaining = await prismaService.cartItem.findMany({
        where: { userId: buyer1Id, skuId: { in: [skuConcSwapAId, skuConcSwapBId, skuConcSharedCId] } },
      })
      expect(remaining).toHaveLength(1)
      expect(remaining[0].skuId).toBe(skuConcSharedCId)
      expect(remaining[0].quantity).toBe(3)
    })

    it('handles parallel double-click PUT A->B and PUT A->B by merging exactly once (1x200, 1x404)', async () => {
      const [rowA, rowB] = await Promise.all([
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuConcSwapAId, quantity: 1 } }),
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuConcSwapBId, quantity: 2 } }),
      ])

      const [res1, res2] = await Promise.all([
        request(app.getHttpServer())
          .put(`${cartUrl}/${rowA.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuConcSwapBId, quantity: 2 }),
        request(app.getHttpServer())
          .put(`${cartUrl}/${rowA.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuConcSwapBId, quantity: 2 }),
      ])

      const statuses = [res1.status, res2.status].sort((a, b) => a - b)
      expect(statuses).toEqual([200, 404])

      const notFoundRes = res1.status === 404 ? res1 : res2
      expect((notFoundRes.body as ErrorBody).message).toBe('Error.NotFoundCartItem')

      const [afterA, afterB] = await Promise.all([
        prismaService.cartItem.findUnique({ where: { id: rowA.id } }),
        prismaService.cartItem.findUnique({ where: { id: rowB.id } }),
      ])
      expect(afterA).toBeNull()
      expect(afterB?.quantity).toBe(4)
    })

    it('serializes parallel POST /cart/delete and PUT Auto-Merge without deadlock (0x 500/40P01)', async () => {
      const [rowA, rowB] = await Promise.all([
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuConcSwapAId, quantity: 1 } }),
        prismaService.cartItem.create({ data: { userId: buyer1Id, skuId: skuConcSwapBId, quantity: 1 } }),
      ])

      const [delRes, putRes] = await Promise.all([
        request(app.getHttpServer())
          .post(`${cartUrl}/delete`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ cartItemIds: [rowB.id, rowA.id] }),
        request(app.getHttpServer())
          .put(`${cartUrl}/${rowA.id}`)
          .set('Authorization', `Bearer ${buyer1Token}`)
          .send({ skuId: skuConcSwapBId, quantity: 1 }),
      ])

      expect(delRes.status).toBe(200)
      expect([200, 404]).toContain(putRes.status)
      if (putRes.status === 404) {
        expect((putRes.body as ErrorBody).message).toBe('Error.NotFoundCartItem')
        expect((delRes.body as Envelope<DeleteCartPayload>).data).toEqual({ deletedCount: 2 })
      } else {
        expect((delRes.body as Envelope<DeleteCartPayload>).data).toEqual({ deletedCount: 1 })
      }

      const remaining = await prismaService.cartItem.findMany({
        where: { userId: buyer1Id, skuId: { in: [skuConcSwapAId, skuConcSwapBId] } },
      })
      expect(remaining).toHaveLength(0)
    })
  })
})
