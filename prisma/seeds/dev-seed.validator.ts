import { generateSKUs } from 'src/modules/product/product.helper'
import { CreateProductBodySchema } from 'src/modules/product/product.model'
import { RoleName } from 'src/shared/constants/role.constant'
import { DEV_SEED_EMAIL_DOMAIN, DevCatalogFixtures } from './dev-catalog.data'

const ALLOWED_SEED_LANGUAGES = new Set<string>(['en', 'vi'])

function assertUniqueTranslationLanguages(
  entityLabel: string,
  translations: Array<{ languageId: string }>,
  errors: string[],
): void {
  const seen = new Set<string>()
  for (const translation of translations) {
    if (!ALLOWED_SEED_LANGUAGES.has(translation.languageId)) {
      errors.push(`${entityLabel}: unsupported languageId "${translation.languageId}"`)
    }
    if (seen.has(translation.languageId)) {
      errors.push(`${entityLabel}: duplicate translation languageId "${translation.languageId}"`)
    }
    seen.add(translation.languageId)
  }
}

export function validateDevCatalogFixtures(fixtures: DevCatalogFixtures): void {
  const errors: string[] = []

  const userByKey = new Map<string, (typeof fixtures.users)[number]>()
  const seenEmails = new Set<string>()

  for (const user of fixtures.users) {
    if (userByKey.has(user.key)) {
      errors.push(`User "${user.key}": duplicate user key`)
    }
    userByKey.set(user.key, user)

    const normalizedEmail = user.email.trim().toLowerCase()
    if (!normalizedEmail.endsWith(DEV_SEED_EMAIL_DOMAIN)) {
      errors.push(`User "${user.key}": email "${user.email}" must end with "${DEV_SEED_EMAIL_DOMAIN}"`)
    }
    if (seenEmails.has(normalizedEmail)) {
      errors.push(`User "${user.key}": duplicate email "${user.email}"`)
    }
    seenEmails.add(normalizedEmail)

    assertUniqueTranslationLanguages(`User "${user.key}"`, user.translations, errors)
  }

  const brandKeys = new Set<string>()
  const brandNames = new Set<string>()
  for (const brand of fixtures.brands) {
    if (brandKeys.has(brand.key)) {
      errors.push(`Brand "${brand.key}": duplicate brand key`)
    }
    brandKeys.add(brand.key)

    if (brandNames.has(brand.name)) {
      errors.push(`Brand "${brand.key}": duplicate brand name "${brand.name}"`)
    }
    brandNames.add(brand.name)

    assertUniqueTranslationLanguages(`Brand "${brand.key}"`, brand.translations, errors)
  }

  const categoryByKey = new Map<string, (typeof fixtures.categories)[number]>()
  const categoryNameParentKeys = new Set<string>()
  for (const category of fixtures.categories) {
    if (categoryByKey.has(category.key)) {
      errors.push(`Category "${category.key}": duplicate category key`)
    }
    categoryByKey.set(category.key, category)

    const nameParentKey = `${category.parentKey ?? 'ROOT'}::${category.name}`
    if (categoryNameParentKeys.has(nameParentKey)) {
      errors.push(`Category "${category.key}": duplicate category name "${category.name}" under same parent`)
    }
    categoryNameParentKeys.add(nameParentKey)

    assertUniqueTranslationLanguages(`Category "${category.key}"`, category.translations, errors)
  }

  for (const category of fixtures.categories) {
    if (category.parentKey !== null) {
      if (category.parentKey === category.key) {
        errors.push(`Category "${category.key}": cannot reference itself as parent`)
        continue
      }
      const parent = categoryByKey.get(category.parentKey)
      if (!parent) {
        errors.push(`Category "${category.key}": unknown parentKey "${category.parentKey}"`)
      } else if (parent.parentKey !== null) {
        errors.push(
          `Category "${category.key}": exceeds 2-level hierarchy (parent "${parent.key}" already has parent "${parent.parentKey}")`,
        )
      }
    }
  }

  const productKeys = new Set<string>()
  const sellerProductNames = new Set<string>()

  for (const product of fixtures.products) {
    if (productKeys.has(product.key)) {
      errors.push(`Product "${product.key}": duplicate product key`)
    }
    productKeys.add(product.key)

    const seller = userByKey.get(product.sellerKey)
    if (!seller) {
      errors.push(`Product "${product.key}": unknown sellerKey "${product.sellerKey}"`)
    } else if (seller.roleName !== RoleName.Seller) {
      errors.push(`Product "${product.key}": sellerKey "${product.sellerKey}" must have role SELLER`)
    }

    const sellerNameKey = `${product.sellerKey}::${product.name}`
    if (sellerProductNames.has(sellerNameKey)) {
      errors.push(
        `Product "${product.key}": duplicate product name "${product.name}" for seller "${product.sellerKey}"`,
      )
    }
    sellerProductNames.add(sellerNameKey)

    if (!brandKeys.has(product.brandKey)) {
      errors.push(`Product "${product.key}": unknown brandKey "${product.brandKey}"`)
    }

    if (product.categoryKeys.length === 0) {
      errors.push(`Product "${product.key}": must have at least 1 categoryKey`)
    }
    const seenCatKeys = new Set<string>()
    for (const catKey of product.categoryKeys) {
      if (!categoryByKey.has(catKey)) {
        errors.push(`Product "${product.key}": unknown categoryKey "${catKey}"`)
      }
      if (seenCatKeys.has(catKey)) {
        errors.push(`Product "${product.key}": duplicate categoryKey "${catKey}"`)
      }
      seenCatKeys.add(catKey)
    }

    const parsed = CreateProductBodySchema.safeParse({
      name: product.name,
      publishedAt: product.publish.mode === 'draft' ? null : new Date().toISOString(),
      basePrice: product.basePrice,
      virtualPrice: product.virtualPrice,
      brandId: 1,
      images: product.images,
      categories: product.categoryKeys.map((_, index) => index + 1),
      variants: product.variants,
      skus: product.skus,
    })

    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
        .join('; ')
      errors.push(`Product "${product.key}": schema invariant violation (${issues})`)
    } else {
      const expectedSkuValues = generateSKUs(product.variants)
      const actualSkuValues = product.skus.map((sku) => sku.value)
      if (expectedSkuValues.length !== actualSkuValues.length) {
        errors.push(
          `Product "${product.key}": expected ${expectedSkuValues.length} SKUs from variants, got ${actualSkuValues.length}`,
        )
      }
    }

    assertUniqueTranslationLanguages(`Product "${product.key}"`, product.translations, errors)
  }

  if (errors.length > 0) {
    throw new Error(`Dev catalog fixture validation failed:\n- ${errors.join('\n- ')}`)
  }
}
