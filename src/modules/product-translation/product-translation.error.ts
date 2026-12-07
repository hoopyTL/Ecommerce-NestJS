import { UnprocessableEntityException } from '@nestjs/common'

export const ProductTranslationAlreadyExistsException = new UnprocessableEntityException([
  {
    message: 'Error.ProductTranslationAlreadyExists',
    path: 'languageId',
  },
])
