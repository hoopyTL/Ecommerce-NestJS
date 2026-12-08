import { Injectable } from '@nestjs/common'
import { GetCartResType } from './cart.model'
import { CartListParams, CartRepo } from './cart.repo'

@Injectable()
export class CartService {
  constructor(private readonly cartRepo: CartRepo) {}

  async getCart(params: CartListParams): Promise<GetCartResType> {
    return this.cartRepo.list(params)
  }
}
