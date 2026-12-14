import { JwtService } from '@nestjs/jwt'
import { PrismaClient } from '@prisma/client'
import { randomUUID } from 'crypto'
import * as fs from 'fs'
import * as path from 'path'
import { envConfig } from 'src/shared/config/env.config'
import { assertNonProductionEnvironment } from '../../prisma/seeds/dev-seed.helper'
import {
  PERF_BRAND_PREFIX,
  PERF_BUYER_ROLE_NAME,
  PERF_CART_BUYER_EMAIL,
  PERF_CART_ITEMS_PER_SELLER,
  PERF_CHILD_CATEGORY_PREFIX,
  PERF_FLASH_BUYER_COUNT,
  PERF_FLASH_SALE_INITIAL_STOCK,
  PERF_FLASH_SALE_PRODUCT_NAME,
  PERF_RBAC_BUYER_COUNT,
  PERF_SELLER_COUNT,
  formatPerfFlashBuyerEmail,
  formatPerfRbacBuyerEmail,
  formatPerfSellerEmail,
} from '../../prisma/seeds/perf-seed.helper'
import { PERF_SEARCH_KEYWORDS_EN, PERF_SEARCH_KEYWORDS_VI } from '../../prisma/seeds/perf-zipf.helper'

const RUNTIME_DIR = path.resolve(__dirname, '..', '.runtime')

function rfc5737Ip(block: 1 | 2 | 3, index0Based: number): string {
  const octet = (index0Based % 250) + 1
  if (block === 1) return `192.0.2.${octet}`
  if (block === 2) return `198.51.100.${octet}`
  return `203.0.113.${octet}`
}

async function main() {
  assertNonProductionEnvironment(envConfig.NODE_ENV)

  const prisma = new PrismaClient()
  const jwtService = new JwtService()

  try {
    const rbacEmails = Array.from({ length: PERF_RBAC_BUYER_COUNT }, (_, i) => formatPerfRbacBuyerEmail(i + 1))
    const flashEmails = Array.from({ length: PERF_FLASH_BUYER_COUNT }, (_, i) => formatPerfFlashBuyerEmail(i + 1))
    const sellerEmails = Array.from({ length: PERF_SELLER_COUNT }, (_, i) => formatPerfSellerEmail(i + 1))

    const [rbacUsers, flashUsers, sellerUsers, cartBuyer, flashProduct, brands, childCategories] = await Promise.all([
      prisma.user.findMany({
        where: { email: { in: rbacEmails }, deletedAt: null },
        select: { id: true, email: true, roleId: true },
        orderBy: { email: 'asc' },
      }),
      prisma.user.findMany({
        where: { email: { in: flashEmails }, deletedAt: null },
        select: { id: true, email: true, roleId: true },
        orderBy: { email: 'asc' },
      }),
      prisma.user.findMany({
        where: { email: { in: sellerEmails }, deletedAt: null },
        select: { id: true, email: true },
        orderBy: { email: 'asc' },
      }),
      prisma.user.findFirst({
        where: { email: PERF_CART_BUYER_EMAIL, deletedAt: null },
        select: { id: true, email: true },
      }),
      prisma.product.findFirst({
        where: { name: PERF_FLASH_SALE_PRODUCT_NAME, deletedAt: null },
        select: {
          id: true,
          createdById: true,
          skus: {
            where: { deletedAt: null },
            select: { id: true, createdById: true },
            take: 1,
          },
        },
      }),
      prisma.brand.findMany({
        where: { name: { startsWith: PERF_BRAND_PREFIX }, deletedAt: null },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      prisma.category.findMany({
        where: { name: { startsWith: PERF_CHILD_CATEGORY_PREFIX }, deletedAt: null },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ])

    if (rbacUsers.length < PERF_RBAC_BUYER_COUNT || flashUsers.length < PERF_FLASH_BUYER_COUNT) {
      throw new Error(
        `Missing perf buyer accounts (rbac=${rbacUsers.length}/${PERF_RBAC_BUYER_COUNT}, flash=${flashUsers.length}/${PERF_FLASH_BUYER_COUNT}). Run "npm run prisma:seed:perf" first.`,
      )
    }
    if (!flashProduct || flashProduct.skus.length === 0) {
      throw new Error(
        `Missing Flash Sale product "${PERF_FLASH_SALE_PRODUCT_NAME}". Run "npm run prisma:seed:perf" first.`,
      )
    }
    if (!cartBuyer) {
      throw new Error(`Missing cart benchmark user "${PERF_CART_BUYER_EMAIL}". Run "npm run prisma:seed:perf" first.`)
    }

    const flashSku = flashProduct.skus[0]
    const flashShopId = flashProduct.createdById

    // 1. Verify RBAC buyers strictly have 0 orders so Scenario A measures pure RBAC + empty-list query
    const rbacUserIds = rbacUsers.map((u) => u.id)
    const rbacOrderCount = await prisma.order.count({ where: { userId: { in: rbacUserIds } } })
    if (rbacOrderCount > 0) {
      throw new Error(
        `RBAC buyer pool has ${rbacOrderCount} unexpected order(s); expected 0. Clean or re-seed perf data.`,
      )
    }

    const rbacBuyers = await Promise.all(
      rbacUsers.map(async (u, idx) => ({
        userId: u.id,
        email: u.email,
        ip: rfc5737Ip(1, idx),
        token: await jwtService.signAsync(
          {
            userId: u.id,
            deviceId: 1,
            roleId: u.roleId,
            roleName: PERF_BUYER_ROLE_NAME,
            uuid: randomUUID(),
          },
          {
            secret: envConfig.ACCESS_TOKEN_SECRET,
            expiresIn: '2h',
            algorithm: 'HS256',
          },
        ),
      })),
    )

    // 2. Reset Flash Sale state cleanly for the 200 Flash Sale buyers & stock = 50
    const flashUserIds = flashUsers.map((u) => u.id)
    await prisma.cartItem.deleteMany({ where: { userId: { in: flashUserIds } } })

    const oldFlashOrders = await prisma.order.findMany({
      where: { userId: { in: flashUserIds } },
      select: { id: true, paymentId: true },
    })
    if (oldFlashOrders.length > 0) {
      const oldOrderIds = oldFlashOrders.map((o) => o.id)
      const oldPaymentIds = Array.from(new Set(oldFlashOrders.map((o) => o.paymentId)))
      await prisma.productSKUSnapshot.deleteMany({ where: { orderId: { in: oldOrderIds } } })
      await prisma.order.deleteMany({ where: { id: { in: oldOrderIds } } })
      await prisma.payment.deleteMany({ where: { id: { in: oldPaymentIds } } })
    }

    await prisma.sKU.update({
      where: { id: flashSku.id },
      data: { stock: PERF_FLASH_SALE_INITIAL_STOCK },
    })

    const createdCartItems = await prisma.cartItem.createManyAndReturn({
      data: flashUsers.map((u) => ({
        userId: u.id,
        skuId: flashSku.id,
        quantity: 1,
      })),
      select: { id: true, userId: true },
    })
    const cartItemIdByUserId = new Map(createdCartItems.map((c) => [c.userId, c.id]))

    const flashBuyers = await Promise.all(
      flashUsers.map(async (u, idx) => ({
        userId: u.id,
        email: u.email,
        cartItemId: cartItemIdByUserId.get(u.id)!,
        skuId: flashSku.id,
        shopId: flashShopId,
        ip: rfc5737Ip(2, idx),
        token: await jwtService.signAsync(
          {
            userId: u.id,
            deviceId: 1,
            roleId: u.roleId,
            roleName: PERF_BUYER_ROLE_NAME,
            uuid: randomUUID(),
          },
          {
            secret: envConfig.ACCESS_TOKEN_SECRET,
            expiresIn: '2h',
            algorithm: 'HS256',
          },
        ),
      })),
    )

    // 3. Ensure perf-cart-buyer holds ~60 CartItems across all 10 Perf Sellers for CartRepo.list EXPLAIN
    const existingCartCount = await prisma.cartItem.count({ where: { userId: cartBuyer.id } })
    if (existingCartCount < PERF_SELLER_COUNT * PERF_CART_ITEMS_PER_SELLER) {
      const now = new Date()
      const rows: Array<{ userId: number; skuId: number; quantity: number }> = []
      for (const seller of sellerUsers) {
        const skus = await prisma.sKU.findMany({
          where: {
            createdById: seller.id,
            deletedAt: null,
            id: { not: flashSku.id },
            stock: { gt: 0 },
            product: { deletedAt: null, publishedAt: { not: null, lte: now } },
          },
          select: { id: true },
          take: PERF_CART_ITEMS_PER_SELLER,
          orderBy: { id: 'asc' },
        })
        for (const s of skus) {
          rows.push({ userId: cartBuyer.id, skuId: s.id, quantity: 1 })
        }
      }
      if (rows.length > 0) {
        await prisma.cartItem.createMany({ data: rows, skipDuplicates: true })
      }
    }

    // 4. Write runtime fixture files into perf/.runtime/ (gitignored)
    await fs.promises.mkdir(RUNTIME_DIR, { recursive: true })

    await Promise.all([
      fs.promises.writeFile(
        path.join(RUNTIME_DIR, 'rbac-fixtures.json'),
        JSON.stringify({ generatedAt: new Date().toISOString(), buyers: rbacBuyers }, null, 2),
      ),
      fs.promises.writeFile(
        path.join(RUNTIME_DIR, 'flash-sale-fixtures.json'),
        JSON.stringify(
          {
            generatedAt: new Date().toISOString(),
            productId: flashProduct.id,
            skuId: flashSku.id,
            shopId: flashShopId,
            initialStock: PERF_FLASH_SALE_INITIAL_STOCK,
            buyers: flashBuyers,
          },
          null,
          2,
        ),
      ),
      fs.promises.writeFile(
        path.join(RUNTIME_DIR, 'catalog-fixtures.json'),
        JSON.stringify(
          {
            generatedAt: new Date().toISOString(),
            hotBrandIds: brands.slice(0, 2).map((b) => b.id),
            coldBrandIds: brands.slice(-3).map((b) => b.id),
            hotCategoryIds: childCategories.slice(0, 2).map((c) => c.id),
            coldCategoryIds: childCategories.slice(-3).map((c) => c.id),
            keywordsEn: [...PERF_SEARCH_KEYWORDS_EN],
            keywordsVi: [...PERF_SEARCH_KEYWORDS_VI],
          },
          null,
          2,
        ),
      ),
    ])

    console.log(`[perf:k6:prepare] Wrote fixtures to ${RUNTIME_DIR}`)
    console.log(`  - rbac-fixtures.json: ${rbacBuyers.length} RBAC buyers (0 orders)`)
    console.log(
      `  - flash-sale-fixtures.json: ${flashBuyers.length} Flash buyers, skuId=${flashSku.id}, shopId=${flashShopId}, stock=${PERF_FLASH_SALE_INITIAL_STOCK}`,
    )
    console.log(
      `  - catalog-fixtures.json: ${brands.length} brands (hot=${brands
        .slice(0, 2)
        .map((b) => b.id)
        .join(',')}), ${childCategories.length} categories (hot=${childCategories
        .slice(0, 2)
        .map((c) => c.id)
        .join(',')})`,
    )
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error('[perf:k6:prepare] Failed:', error instanceof Error ? error.message : error)
  process.exit(1)
})
