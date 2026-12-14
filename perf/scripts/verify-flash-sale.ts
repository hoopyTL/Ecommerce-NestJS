import { PrismaClient } from '@prisma/client'
import {
  PERF_FLASH_BUYER_COUNT,
  PERF_FLASH_SALE_INITIAL_STOCK,
  PERF_FLASH_SALE_PRODUCT_NAME,
  formatPerfFlashBuyerEmail,
} from '../../prisma/seeds/perf-seed.helper'

interface SkuHotStatRow {
  n_tup_upd: bigint
  n_tup_hot_upd: bigint
  hot_ratio_pct: string | null
}

async function main() {
  const prisma = new PrismaClient()
  try {
    const flashEmails = Array.from({ length: PERF_FLASH_BUYER_COUNT }, (_, i) => formatPerfFlashBuyerEmail(i + 1))

    const [flashProduct, flashBuyers] = await Promise.all([
      prisma.product.findFirstOrThrow({
        where: { name: PERF_FLASH_SALE_PRODUCT_NAME, deletedAt: null },
        select: {
          id: true,
          skus: {
            where: { deletedAt: null },
            select: { id: true, stock: true },
            take: 1,
          },
        },
      }),
      prisma.user.findMany({
        where: { email: { in: flashEmails }, deletedAt: null },
        select: { id: true },
      }),
    ])

    const flashSku = flashProduct.skus[0]
    const flashBuyerIds = flashBuyers.map((u) => u.id)

    const [ordersCount, snapshotAgg, remainingCartItems, hotStats] = await Promise.all([
      prisma.order.count({
        where: { userId: { in: flashBuyerIds }, deletedAt: null },
      }),
      prisma.productSKUSnapshot.aggregate({
        where: { skuId: flashSku.id, order: { userId: { in: flashBuyerIds }, deletedAt: null } },
        _sum: { quantity: true },
      }),
      prisma.cartItem.count({
        where: { userId: { in: flashBuyerIds }, skuId: flashSku.id },
      }),
      prisma.$queryRaw<SkuHotStatRow[]>`
        SELECT
          n_tup_upd,
          n_tup_hot_upd,
          CASE
            WHEN n_tup_upd > 0 THEN round((n_tup_hot_upd::numeric / n_tup_upd::numeric) * 100, 2)::text
            ELSE NULL
          END AS hot_ratio_pct
        FROM pg_stat_user_tables
        WHERE relname = 'SKU'
      `,
    ])

    const totalQuantitySold = snapshotAgg._sum.quantity ?? 0
    const oversold = Math.max(0, totalQuantitySold - PERF_FLASH_SALE_INITIAL_STOCK)
    const skuHot = hotStats[0]

    console.log('=== Flash Sale PostgreSQL Post-Run Audit ===')
    console.log(`SKU ID:                ${flashSku.id}`)
    console.log(`Initial stock:         ${PERF_FLASH_SALE_INITIAL_STOCK}`)
    console.log(`Remaining SKU stock:   ${flashSku.stock}`)
    console.log(`Orders created:        ${ordersCount}`)
    console.log(`Total quantity sold:   ${totalQuantitySold}`)
    console.log(
      `Remaining cart items:  ${remainingCartItems} (expected ${PERF_FLASH_BUYER_COUNT - PERF_FLASH_SALE_INITIAL_STOCK})`,
    )
    console.log(`Oversold units:        ${oversold}`)
    if (skuHot) {
      console.log(
        `SKU HOT updates:       ${skuHot.n_tup_hot_upd.toString()}/${skuHot.n_tup_upd.toString()} (${skuHot.hot_ratio_pct ?? 'N/A'}%)`,
      )
    }

    const passed =
      flashSku.stock === 0 &&
      ordersCount === PERF_FLASH_SALE_INITIAL_STOCK &&
      totalQuantitySold === PERF_FLASH_SALE_INITIAL_STOCK &&
      oversold === 0

    if (!passed) {
      console.error('[verify-flash-sale] FAILED: inventory/order invariants violated!')
      process.exit(1)
    }
    console.log('[verify-flash-sale] PASS: 0 oversold, exact 50 orders, SKU stock = 0')
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error('[verify-flash-sale] Error:', error instanceof Error ? error.message : error)
  process.exit(1)
})
