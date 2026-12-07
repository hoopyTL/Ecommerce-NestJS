import { VariantsType } from 'src/shared/models/shared-product.model'
import { z } from 'zod'
import { ProductValidationError } from './product.error'

export function generateSKUs(variants: VariantsType): string[] {
  if (variants.length === 0) {
    return ['']
  }

  return variants.reduce<string[]>(
    (acc, variant) =>
      acc.flatMap((prefix) => variant.options.map((option) => (prefix ? `${prefix}-${option}` : option))),
    [''],
  )
}

export function validateVariantsAndSKUs(
  variants: VariantsType,
  skus: Array<{ value: string }>,
  ctx: z.RefinementCtx,
): void {
  const seenVariantNames = new Set<string>()
  let hasVariantError = false

  for (let variantIndex = 0; variantIndex < variants.length; variantIndex += 1) {
    const variant = variants[variantIndex]
    const normalizedName = variant.value.toLowerCase()

    if (seenVariantNames.has(normalizedName)) {
      hasVariantError = true
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['variants', variantIndex, 'value'],
        message: ProductValidationError.DuplicateVariantValue,
      })
    } else {
      seenVariantNames.add(normalizedName)
    }

    const seenOptions = new Set<string>()
    for (let optionIndex = 0; optionIndex < variant.options.length; optionIndex += 1) {
      const option = variant.options[optionIndex]

      if (option.includes('-')) {
        hasVariantError = true
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['variants', variantIndex, 'options', optionIndex],
          message: ProductValidationError.InvalidVariantOption,
        })
      }

      const normalizedOption = option.toLowerCase()
      if (seenOptions.has(normalizedOption)) {
        hasVariantError = true
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['variants', variantIndex, 'options', optionIndex],
          message: ProductValidationError.DuplicateVariantOption,
        })
      } else {
        seenOptions.add(normalizedOption)
      }
    }
  }

  if (hasVariantError) {
    return
  }

  // Guard against exponential Cartesian OOM before allocating generated SKU array
  let expectedCount = 1
  for (const variant of variants) {
    expectedCount *= variant.options.length
    if (expectedCount > skus.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['skus'],
        message: ProductValidationError.SKUsMismatchVariants,
      })
      return
    }
  }

  if (expectedCount !== skus.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['skus'],
      message: ProductValidationError.SKUsMismatchVariants,
    })
    return
  }

  const expectedSet = new Set(generateSKUs(variants))
  const providedSet = new Set(skus.map((sku) => sku.value))

  if (providedSet.size !== expectedSet.size) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['skus'],
      message: ProductValidationError.SKUsMismatchVariants,
    })
    return
  }

  for (const value of providedSet) {
    if (!expectedSet.has(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['skus'],
        message: ProductValidationError.SKUsMismatchVariants,
      })
      return
    }
  }
}
