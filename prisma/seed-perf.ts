import { PrismaClient } from '@prisma/client'
import { envConfig } from 'src/shared/config/env.config'
import { cleanPerfSeedData, parsePerfSeedCliArgs, seedPerfDataset } from './seeds/perf-seed.helper'

async function main() {
  const { clean, reset, productCount } = parsePerfSeedCliArgs(process.argv.slice(2))
  const prisma = new PrismaClient()

  try {
    if (clean) {
      const cleaned = await cleanPerfSeedData(prisma, { nodeEnv: envConfig.NODE_ENV })
      console.log(
        `[seed:perf] Cleaned perf data -> Products: ${cleaned.deletedProducts}, Categories: ${cleaned.deletedCategories}, Brands: ${cleaned.deletedBrands}, CartItems: ${cleaned.deletedCartItems}, Orders: ${cleaned.deletedOrders}, Payments: ${cleaned.deletedPayments}, Users: ${cleaned.deletedUsers}, Roles: ${cleaned.deletedRoles}`,
      )
      return
    }

    const summary = await seedPerfDataset(prisma, {
      nodeEnv: envConfig.NODE_ENV,
      reset,
      productCount,
    })

    console.log(`[seed:perf] Completed in ${(summary.elapsedMs / 1000).toFixed(2)}s`)
    console.log(
      `[seed:perf] Actors -> Sellers: ${summary.sellersCount}, RBAC Buyers: ${summary.rbacBuyersCount}, Flash Buyers: ${summary.flashBuyersCount}, Cart Buyer items: +${summary.cartItemsCreatedForCartBuyer}`,
    )
    console.log(
      `[seed:perf] Catalog -> Brands: ${summary.brandsCount}, Categories: ${summary.categoriesCount}, Products created: +${summary.productsCreated}, SKUs: +${summary.skusCreated}, Translations: +${summary.translationsCreated}, Category links: +${summary.categoryLinksCreated}`,
    )
    console.log(
      `[seed:perf] Flash Sale target -> productId=${summary.flashSaleProductId}, skuId=${summary.flashSaleSkuId}`,
    )
  } finally {
    await prisma.$disconnect()
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('[seed:perf] Failed:', error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
