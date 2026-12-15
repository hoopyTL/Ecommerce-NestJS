import { PrismaClient } from '@prisma/client'
import { envConfig } from 'src/shared/config/env.config'
import { parseDevSeedCliArgs, seedDevCatalog } from './seeds/dev-seed.helper'

async function main() {
  const { reset } = parseDevSeedCliArgs(process.argv.slice(2))
  const prisma = new PrismaClient()

  try {
    const summary = await seedDevCatalog(prisma, {
      nodeEnv: envConfig.NODE_ENV,
      reset,
    })

    console.log(`[seed:dev] Mode: ${summary.resetExecuted ? 'RESET + SEED' : 'IDEMPOTENT SEED'}`)

    if (summary.resetResult) {
      const r = summary.resetResult
      console.log(
        `[seed:dev] Reset deleted -> Products: ${r.deletedProducts}, Categories: ${r.deletedCategories}, Brands: ${r.deletedBrands}, Users: ${r.deletedUsers}`,
      )
      if (r.skippedEntities.length > 0) {
        console.log(`[seed:dev] Preserved referenced entities during reset: ${r.skippedEntities.join(', ')}`)
      }
    }

    console.log(`[seed:dev] Users: +${summary.usersCreated} created, ${summary.usersSkipped} skipped`)
    console.log(`[seed:dev] SELLER RBAC permissions connected: +${summary.sellerPermissionsConnected}`)
    console.log(`[seed:dev] Brands: +${summary.brandsCreated} created, ${summary.brandsSkipped} skipped`)
    console.log(`[seed:dev] Categories: +${summary.categoriesCreated} created, ${summary.categoriesSkipped} skipped`)
    console.log(`[seed:dev] Products: +${summary.productsCreated} created, ${summary.productsSkipped} skipped`)
    console.log(
      `[seed:dev] SKUs created: +${summary.skusCreated} | Translations: +${summary.translationsCreated} created, ${summary.translationsUpdated} updated`,
    )
    console.log('[seed:dev] Dev accounts ready for Postman / Frontend:')
    for (const account of summary.devAccounts) {
      console.log(
        `  - [${account.role}/${account.status}] ${account.email} | password: ${account.password} | userId: ${account.userId}`,
      )
    }
  } finally {
    await prisma.$disconnect()
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('[seed:dev] Failed:', error instanceof Error ? error.message : error)
    process.exit(1)
  })
}
