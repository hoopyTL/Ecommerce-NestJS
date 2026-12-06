import { UnprocessableEntityException } from '@nestjs/common'

export const ProductValidationError = {
  InvalidVirtualPrice: 'Error.InvalidVirtualPrice',
  DuplicateVariantValue: 'Error.DuplicateVariantValue',
  DuplicateVariantOption: 'Error.DuplicateVariantOption',
  InvalidVariantOption: 'Error.InvalidVariantOption',
  SKUsMismatchVariants: 'Error.SKUsMismatchVariants',
  DuplicateCategoryIds: 'Error.DuplicateCategoryIds',
  InvalidPriceRange: 'Error.InvalidPriceRange',
} as const

export const SKUValueAlreadyExistsException = new UnprocessableEntityException([
  {
    message: 'Error.SKUValueAlreadyExists',
    path: 'skus',
  },
])
