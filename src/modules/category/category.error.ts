import { UnprocessableEntityException } from '@nestjs/common'

export const CategoryCannotBeItsOwnParentException = new UnprocessableEntityException([
  {
    message: 'Error.CategoryCannotBeItsOwnParent',
    path: 'parentCategoryId',
  },
])

export const MaxCategoryDepthExceededException = new UnprocessableEntityException([
  {
    message: 'Error.MaxCategoryDepthExceeded',
    path: 'parentCategoryId',
  },
])

export const CategoryHasChildrenCannotHaveParentException = new UnprocessableEntityException([
  {
    message: 'Error.CategoryHasChildrenCannotHaveParent',
    path: 'parentCategoryId',
  },
])
