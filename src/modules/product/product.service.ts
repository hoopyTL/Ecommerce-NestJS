import { Injectable } from '@nestjs/common'
import { GetProductDetailResType, GetProductsQueryType, GetProductsResType } from './product.model'
import { ProductRepo } from './product.repo'
import { NotFoundRecordException } from 'src/shared/error'

@Injectable()
export class ProductService {
  constructor(private readonly productRepo: ProductRepo) {}

  list(query: GetProductsQueryType, languageId: string): Promise<GetProductsResType> {
    return this.productRepo.list({
      ...query,
      isPublic: true,
      languageId,
    })
  }

  async getDetail(productId: number, languageId: string): Promise<GetProductDetailResType> {
    const detail = await this.productRepo.findDetailById({
      id: productId,
      languageId,
      isPublicOnly: true,
    })
    if (!detail) {
      throw NotFoundRecordException
    }
    return detail
  }
}
