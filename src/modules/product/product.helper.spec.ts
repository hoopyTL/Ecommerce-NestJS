import { OrderBy, SortBy } from 'src/shared/constants/other.constant'
import { ProductValidationError } from './product.error'
import { generateSKUs } from './product.helper'
import { CreateProductBodySchema, GetManageProductsQuerySchema, GetProductsQuerySchema } from './product.model'

describe('Product helpers and Zod schemas', () => {
  const validSimpleProduct = {
    name: 'Basic T-Shirt',
    publishedAt: '2026-12-06T00:00:00.000Z',
    basePrice: 150000,
    virtualPrice: 200000,
    brandId: 1,
    images: ['https://cdn.example.com/shirt.png'],
    categories: [1, 2],
    variants: [],
    skus: [{ value: '', price: 150000, stock: 10, image: '' }],
  }

  describe('generateSKUs', () => {
    it('returns a single empty SKU value when variants array is empty', () => {
      expect(generateSKUs([])).toEqual([''])
    })

    it('returns options directly for a single variant group', () => {
      expect(generateSKUs([{ value: 'Size', options: ['S', 'M', 'L'] }])).toEqual(['S', 'M', 'L'])
    })

    it('generates Cartesian product joined by hyphen across multiple variant groups', () => {
      expect(
        generateSKUs([
          { value: 'Color', options: ['Red', 'Blue'] },
          { value: 'Size', options: ['M', 'L'] },
        ]),
      ).toEqual(['Red-M', 'Red-L', 'Blue-M', 'Blue-L'])
    })
  })

  describe('CreateProductBodySchema', () => {
    it('accepts a valid simple product without variants and transforms ISO publishedAt to Date', () => {
      const parsed = CreateProductBodySchema.parse(validSimpleProduct)
      expect(parsed.publishedAt).toBeInstanceOf(Date)
      expect(parsed.publishedAt?.toISOString()).toBe('2026-12-06T00:00:00.000Z')
      expect(parsed.skus).toHaveLength(1)
      expect(parsed.skus[0].value).toBe('')
    })

    it('accepts null and omitted publishedAt, as well as timezone offsets, and trims variant/SKU values', () => {
      const draftWithNull = CreateProductBodySchema.parse({ ...validSimpleProduct, publishedAt: null })
      expect(draftWithNull.publishedAt).toBeNull()

      const draftOmitted = CreateProductBodySchema.parse({ ...validSimpleProduct, publishedAt: undefined })
      expect(draftOmitted.publishedAt).toBeUndefined()

      const multiVariant = CreateProductBodySchema.parse({
        ...validSimpleProduct,
        publishedAt: '2026-12-06T07:00:00+07:00',
        basePrice: 100000,
        virtualPrice: 100000,
        images: [],
        variants: [
          { value: ' Color ', options: [' Red ', ' Blue '] },
          { value: ' Size ', options: [' M '] },
        ],
        skus: [
          { value: ' Blue-M ', price: 110000, stock: 0, image: '' },
          { value: ' Red-M ', price: 100000, stock: 5, image: 'https://cdn.example.com/red.png' },
        ],
      })

      expect(multiVariant.publishedAt?.toISOString()).toBe('2026-12-06T00:00:00.000Z')
      expect(multiVariant.variants[0]).toEqual({ value: 'Color', options: ['Red', 'Blue'] })
      expect(multiVariant.skus.map((s) => s.value)).toEqual(['Blue-M', 'Red-M'])
    })

    it('rejects numeric 0 or non-ISO strings for publishedAt', () => {
      expect(CreateProductBodySchema.safeParse({ ...validSimpleProduct, publishedAt: 0 }).success).toBe(false)
      expect(CreateProductBodySchema.safeParse({ ...validSimpleProduct, publishedAt: '2026-12-06' }).success).toBe(
        false,
      )
    })

    it('rejects non-positive basePrice, virtualPrice, sku.price and virtualPrice < basePrice', () => {
      expect(CreateProductBodySchema.safeParse({ ...validSimpleProduct, basePrice: 0 }).success).toBe(false)
      expect(CreateProductBodySchema.safeParse({ ...validSimpleProduct, virtualPrice: -10 }).success).toBe(false)
      expect(
        CreateProductBodySchema.safeParse({
          ...validSimpleProduct,
          skus: [{ value: '', price: 0, stock: 5, image: '' }],
        }).success,
      ).toBe(false)

      const invalidVirtual = CreateProductBodySchema.safeParse({
        ...validSimpleProduct,
        basePrice: 200000,
        virtualPrice: 150000,
      })
      expect(invalidVirtual.success).toBe(false)
      if (!invalidVirtual.success) {
        expect(invalidVirtual.error.issues[0].message).toBe(ProductValidationError.InvalidVirtualPrice)
        expect(invalidVirtual.error.issues[0].path).toEqual(['virtualPrice'])
      }
    })

    it('rejects more than 20 product images and duplicate category IDs', () => {
      const tooManyImages = Array.from({ length: 21 }, (_, idx) => `https://cdn.example.com/${idx}.png`)
      expect(CreateProductBodySchema.safeParse({ ...validSimpleProduct, images: tooManyImages }).success).toBe(false)

      const duplicateCats = CreateProductBodySchema.safeParse({ ...validSimpleProduct, categories: [1, 1] })
      expect(duplicateCats.success).toBe(false)
      if (!duplicateCats.success) {
        expect(duplicateCats.error.issues[0].message).toBe(ProductValidationError.DuplicateCategoryIds)
      }
    })

    it('rejects duplicate variant names, duplicate options, and options containing hyphen', () => {
      const dupVariant = CreateProductBodySchema.safeParse({
        ...validSimpleProduct,
        variants: [
          { value: 'Size', options: ['S'] },
          { value: 'size', options: ['M'] },
        ],
        skus: [{ value: 'S-M', price: 100, stock: 1, image: '' }],
      })
      expect(dupVariant.success).toBe(false)
      if (!dupVariant.success) {
        expect(dupVariant.error.issues[0].message).toBe(ProductValidationError.DuplicateVariantValue)
      }

      const dupOption = CreateProductBodySchema.safeParse({
        ...validSimpleProduct,
        variants: [{ value: 'Size', options: ['M', 'm'] }],
        skus: [
          { value: 'M', price: 100, stock: 1, image: '' },
          { value: 'm', price: 100, stock: 1, image: '' },
        ],
      })
      expect(dupOption.success).toBe(false)
      if (!dupOption.success) {
        expect(dupOption.error.issues[0].message).toBe(ProductValidationError.DuplicateVariantOption)
      }

      const hyphenOption = CreateProductBodySchema.safeParse({
        ...validSimpleProduct,
        variants: [{ value: 'Color', options: ['Blue-Sky'] }],
        skus: [{ value: 'Blue-Sky', price: 100, stock: 1, image: '' }],
      })
      expect(hyphenOption.success).toBe(false)
      if (!hyphenOption.success) {
        expect(hyphenOption.error.issues[0].message).toBe(ProductValidationError.InvalidVariantOption)
      }
    })

    it('rejects mismatched or duplicate SKUs and blocks exponential Cartesian OOM without allocating', () => {
      const mismatched = CreateProductBodySchema.safeParse({
        ...validSimpleProduct,
        variants: [{ value: 'Color', options: ['Red', 'Blue'] }],
        skus: [
          { value: 'Red', price: 100, stock: 1, image: '' },
          { value: 'Red', price: 100, stock: 1, image: '' },
        ],
      })
      expect(mismatched.success).toBe(false)
      if (!mismatched.success) {
        expect(mismatched.error.issues[0].message).toBe(ProductValidationError.SKUsMismatchVariants)
      }

      // 10 groups x 10 options = 10^10 combinations, must exit early in O(groups) without OOM
      const hugeVariants = Array.from({ length: 10 }, (_, g) => ({
        value: `Group${g}`,
        options: Array.from({ length: 10 }, (_, o) => `Opt${o}`),
      }))
      const oomAttempt = CreateProductBodySchema.safeParse({
        ...validSimpleProduct,
        variants: hugeVariants,
        skus: [{ value: 'x', price: 100, stock: 1, image: '' }],
      })
      expect(oomAttempt.success).toBe(false)
      if (!oomAttempt.success) {
        expect(oomAttempt.error.issues[0].message).toBe(ProductValidationError.SKUsMismatchVariants)
      }
    })
  })

  describe('GetProductsQuerySchema & GetManageProductsQuerySchema', () => {
    it('applies defaults, supports ?lang=, and normalizes single/array brandIds & categories', () => {
      const defaults = GetProductsQuerySchema.parse({ lang: 'vi' })
      expect(defaults).toEqual({
        page: 1,
        limit: 10,
        orderBy: OrderBy.CreatedAt,
        sortBy: SortBy.Desc,
      })

      const singleFilters = GetProductsQuerySchema.parse({
        brandIds: '2',
        categories: '5',
        minPrice: '0',
        maxPrice: '500000',
        orderBy: 'sale',
        sortBy: 'asc',
        lang: 'all',
      })
      expect(singleFilters.brandIds).toEqual([2])
      expect(singleFilters.categories).toEqual([5])
      expect(singleFilters.minPrice).toBe(0)
      expect(singleFilters.maxPrice).toBe(500000)

      const multiFilters = GetProductsQuerySchema.parse({
        brandIds: ['1', '3'],
        categories: ['4', '7'],
      })
      expect(multiFilters.brandIds).toEqual([1, 3])
      expect(multiFilters.categories).toEqual([4, 7])
    })

    it('parses isPublic accurately without z.coerce.boolean trap and rejects empty/invalid query values', () => {
      expect(GetManageProductsQuerySchema.parse({ isPublic: 'false', lang: 'vi' }).isPublic).toBe(false)
      expect(GetManageProductsQuerySchema.parse({ isPublic: 'true' }).isPublic).toBe(true)
      expect(GetManageProductsQuerySchema.safeParse({ isPublic: 'yes' }).success).toBe(false)
      expect(GetProductsQuerySchema.safeParse({ minPrice: '' }).success).toBe(false)
      expect(GetProductsQuerySchema.safeParse({ brandIds: '' }).success).toBe(false)

      const reversedRange = GetProductsQuerySchema.safeParse({ minPrice: '500', maxPrice: '100' })
      expect(reversedRange.success).toBe(false)
      if (!reversedRange.success) {
        expect(reversedRange.error.issues[0].message).toBe(ProductValidationError.InvalidPriceRange)
      }
    })
  })
})
