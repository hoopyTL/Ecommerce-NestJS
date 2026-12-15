import { PrismaClient } from '@prisma/client'
import { envConfig } from 'src/shared/config/env.config'
import { parseDemoSeedCliArgs, seedDemoCatalog } from './seeds/demo-seed.helper'

async function main() {
  const { confirmDemo, reset, allowLocalFallback, syncPasswords } = parseDemoSeedCliArgs(process.argv.slice(2))
  const prisma = new PrismaClient()
  const isProd = envConfig.NODE_ENV.trim().toLowerCase() === 'production'

  try {
    const summary = await seedDemoCatalog(prisma, {
      confirmDemo,
      reset,
      allowLocalFallback,
      syncPasswords,
      nodeEnv: envConfig.NODE_ENV,
    })

    console.log(`[seed:demo] Mode: ${summary.resetExecuted ? 'RESET + SEED' : 'IDEMPOTENT SEED'}`)
    console.log(
      `[seed:demo] Media (${summary.mediaMode.toUpperCase()}): +${summary.assetsUploaded} uploaded, ${summary.assetsSkippedExisting} skipped (already present)`,
    )
    console.log(
      `[seed:demo] RBAC connected -> CLIENT: +${summary.clientPermissionsConnected}, SELLER: +${summary.sellerPermissionsConnected}`,
    )
    console.log(
      `[seed:demo] Users: +${summary.usersCreated} created, ${summary.usersSkipped} skipped | Passwords updated: ${summary.passwordsUpdated}`,
    )
    console.log(`[seed:demo] Brands: +${summary.brandsCreated} created, ${summary.brandsSkipped} skipped`)
    console.log(`[seed:demo] Categories: +${summary.categoriesCreated} created, ${summary.categoriesSkipped} skipped`)
    console.log(
      `[seed:demo] Products: +${summary.productsCreated} created, ${summary.productsSkipped} skipped | SKUs: +${summary.skusCreated}`,
    )
    console.log(
      `[seed:demo] Translations: +${summary.translationsCreated} created, ${summary.translationsUpdated} updated`,
    )
    console.log(`[seed:demo] CartItems: +${summary.cartItemsCreated} | Sample Orders: +${summary.ordersCreated}`)
    console.log('[seed:demo] Showcase accounts:')
    for (const acc of summary.demoAccounts) {
      const passwordDisplay = isProd ? '[REDACTED]' : acc.password
      console.log(`  - [${acc.role}] ${acc.email} | password: ${passwordDisplay} | userId: ${acc.userId}`)
    }
  } finally {
    await prisma.$disconnect()
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('[seed:demo] Failed:', error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
