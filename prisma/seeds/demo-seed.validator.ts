import * as fs from 'fs'
import * as path from 'path'
import { generateSKUs } from 'src/modules/product/product.helper'
import { CreateProductBodySchema } from 'src/modules/product/product.model'
import { RoleName } from 'src/shared/constants/role.constant'
import { DEMO_SEED_EMAIL_DOMAIN, DemoCatalogFixtures } from './demo-catalog.data'
import { DEMO_ASSETS_DIR, normalizeAssetRelPath } from './demo-media.helper'

const ALLOWED_SEED_LANGUAGES = new Set<string>(['en', 'vi'])

function assertUniqueTranslations(label: string, translations: Array<{ languageId: string }>, errors: string[]): void {
  const seen = new Set<string>()
  for (const t of translations) {
    if (!ALLOWED_SEED_LANGUAGES.has(t.languageId)) {
      errors.push(`${label}: unsupported languageId "${t.languageId}"`)
    }
    if (seen.has(t.languageId)) {
      errors.push(`${label}: duplicate languageId "${t.languageId}"`)
    }
    seen.add(t.languageId)
  }
}

export function collectDemoAssetPaths(fixtures: DemoCatalogFixtures): string[] {
  const paths = new Set<string>()
  for (const u of fixtures.users) paths.add(u.avatarAsset)
  for (const b of fixtures.brands) paths.add(b.logoAsset)
  for (const c of fixtures.categories) paths.add(c.logoAsset)
  for (const p of fixtures.products) {
    for (const img of p.imageAssets) paths.add(img)
    for (const sku of p.skus) paths.add(sku.imageAsset)
  }
  return Array.from(paths)
}

export function validateDemoCatalogFixtures(
  fixtures: DemoCatalogFixtures,
  options: { assetsDir?: string; checkAssetsExist?: boolean } = {},
): void {
  const assetsDir = options.assetsDir ?? DEMO_ASSETS_DIR
  const checkAssetsExist = options.checkAssetsExist ?? true
  const errors: string[] = []

  const userByKey = new Map<string, (typeof fixtures.users)[number]>()
  const seenEmails = new Set<string>()
  for (const user of fixtures.users) {
    if (userByKey.has(user.key)) errors.push(`User "${user.key}": duplicate key`)
    userByKey.set(user.key, user)

    const normalizedEmail = user.email.trim().toLowerCase()
    if (!normalizedEmail.endsWith(DEMO_SEED_EMAIL_DOMAIN)) {
      errors.push(`User "${user.key}": email "${user.email}" must end with "${DEMO_SEED_EMAIL_DOMAIN}"`)
    }
    if (seenEmails.has(normalizedEmail)) errors.push(`User "${user.key}": duplicate email "${user.email}"`)
    seenEmails.add(normalizedEmail)
    assertUniqueTranslations(`User "${user.key}"`, user.translations, errors)
  }

  const brandKeys = new Set<string>()
  for (const brand of fixtures.brands) {
    if (brandKeys.has(brand.key)) errors.push(`Brand "${brand.key}": duplicate key`)
    brandKeys.add(brand.key)
    assertUniqueTranslations(`Brand "${brand.key}"`, brand.translations, errors)
  }

  const categoryByKey = new Map<string, (typeof fixtures.categories)[number]>()
  for (const category of fixtures.categories) {
    if (categoryByKey.has(category.key)) errors.push(`Category "${category.key}": duplicate key`)
    categoryByKey.set(category.key, category)
    assertUniqueTranslations(`Category "${category.key}"`, category.translations, errors)
  }

  for (const category of fixtures.categories) {
    if (category.parentKey !== null) {
      const parent = categoryByKey.get(category.parentKey)
      if (!parent) {
        errors.push(`Category "${category.key}": unknown parentKey "${category.parentKey}"`)
      } else if (parent.parentKey !== null) {
        errors.push(`Category "${category.key}": exceeds 2-level hierarchy`)
      }
    }
  }

  const productByKey = new Map<string, (typeof fixtures.products)[number]>()
  for (const product of fixtures.products) {
    if (productByKey.has(product.key)) errors.push(`Product "${product.key}": duplicate key`)
    productByKey.set(product.key, product)

    const seller = userByKey.get(product.sellerKey)
    if (!seller || seller.roleName !== RoleName.Seller) {
      errors.push(`Product "${product.key}": sellerKey "${product.sellerKey}" must reference a SELLER user`)
    }
    if (!brandKeys.has(product.brandKey)) {
      errors.push(`Product "${product.key}": unknown brandKey "${product.brandKey}"`)
    }
    for (const catKey of product.categoryKeys) {
      if (!categoryByKey.has(catKey)) {
        errors.push(`Product "${product.key}": unknown categoryKey "${catKey}"`)
      }
    }

    const parsed = CreateProductBodySchema.safeParse({
      name: product.name,
      publishedAt: new Date().toISOString(),
      basePrice: product.basePrice,
      virtualPrice: product.virtualPrice,
      brandId: 1,
      images: product.imageAssets.map((a) => `https://example.com/${a}`),
      categories: product.categoryKeys.map((_, idx) => idx + 1),
      variants: product.variants,
      skus: product.skus.map((sku) => ({
        value: sku.value,
        price: sku.price,
        stock: sku.stock,
        image: `https://example.com/${sku.imageAsset}`,
      })),
    })

    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`).join('; ')
      errors.push(`Product "${product.key}": schema invariant violation (${issues})`)
    } else {
      const expectedSkuValues = generateSKUs(product.variants)
      if (expectedSkuValues.length !== product.skus.length) {
        errors.push(
          `Product "${product.key}": expected ${expectedSkuValues.length} SKUs from variants, got ${product.skus.length}`,
        )
      }
    }

    assertUniqueTranslations(`Product "${product.key}"`, product.translations, errors)
  }

  for (const cartItem of fixtures.cartItems) {
    if (!userByKey.has(cartItem.buyerKey)) errors.push(`CartItem: unknown buyerKey "${cartItem.buyerKey}"`)
    const prod = productByKey.get(cartItem.productKey)
    if (!prod || !prod.skus.some((s) => s.value === cartItem.skuValue)) {
      errors.push(`CartItem: unknown SKU "${cartItem.productKey}:${cartItem.skuValue}"`)
    }
  }

  for (const order of fixtures.orders) {
    if (!userByKey.has(order.buyerKey)) errors.push(`Order "${order.key}": unknown buyerKey "${order.buyerKey}"`)
    const seller = userByKey.get(order.sellerKey)
    if (!seller || seller.roleName !== RoleName.Seller) {
      errors.push(`Order "${order.key}": sellerKey "${order.sellerKey}" must reference a SELLER`)
    }
    for (const item of order.items) {
      const prod = productByKey.get(item.productKey)
      if (!prod || prod.sellerKey !== order.sellerKey || !prod.skus.some((s) => s.value === item.skuValue)) {
        errors.push(
          `Order "${order.key}": invalid item "${item.productKey}:${item.skuValue}" for seller "${order.sellerKey}"`,
        )
      }
    }
  }

  if (checkAssetsExist) {
    for (const relPath of collectDemoAssetPaths(fixtures)) {
      const normalized = normalizeAssetRelPath(relPath)
      const fullPath = path.resolve(assetsDir, normalized)
      if (!fs.existsSync(fullPath)) {
        errors.push(`Missing demo asset file on disk: ${relPath}`)
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(`Demo catalog fixture validation failed:\n- ${errors.join('\n- ')}`)
  }
}
