import { Injectable } from '@nestjs/common'
import {
  CannotAddOwnProductToCartException,
  DifferentProductSKUException,
  InvalidQuantityException,
  NotFoundCartItemException,
  NotFoundProductException,
  NotFoundSKUException,
  OutOfStockSKUException,
} from './cart.error'
import { AddToCartBodyType, CartItemType, DeleteCartBodyType, DeleteCartResType, GetCartResType } from './cart.model'
import { CartListParams, CartRepo, CartUpdateParams, UpdateCartItemResult } from './cart.repo'
import { isForeignKeyConstraintPrismaError, isNotFoundPrismaError } from 'src/shared/helpers'

@Injectable()
export class CartService {
  constructor(private readonly cartRepo: CartRepo) {}

  private throwCartFailure(status: Exclude<UpdateCartItemResult['status'], 'OK'>): never {
    switch (status) {
      case 'NOT_FOUND_CART_ITEM':
        throw NotFoundCartItemException
      case 'NOT_FOUND_SKU':
        throw NotFoundSKUException
      case 'NOT_FOUND_PRODUCT':
        throw NotFoundProductException
      case 'DIFFERENT_PRODUCT_SKU':
        throw DifferentProductSKUException
      case 'OWN_PRODUCT':
        throw CannotAddOwnProductToCartException
      case 'OUT_OF_STOCK':
        throw OutOfStockSKUException
      case 'INVALID_QUANTITY':
        throw InvalidQuantityException
      default: {
        const _exhaustive: never = status
        throw new Error(`Unhandled cart failure status: ${String(_exhaustive)}`)
      }
    }
  }

  async getCart(params: CartListParams): Promise<GetCartResType> {
    return this.cartRepo.list(params)
  }

  async addToCart(params: { userId: number; body: AddToCartBodyType }): Promise<CartItemType> {
    try {
      const result = await this.cartRepo.create(params)
      if (result.status !== 'OK') {
        this.throwCartFailure(result.status)
      }
      return result.data
    } catch (error) {
      if (isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundSKUException
      }
      if (isNotFoundPrismaError(error)) {
        throw NotFoundCartItemException
      }
      throw error
    }
  }

  async updateCartItem(params: CartUpdateParams): Promise<CartItemType> {
    try {
      const result = await this.cartRepo.update(params)
      if (result.status !== 'OK') {
        this.throwCartFailure(result.status)
      }
      return result.data
    } catch (error) {
      if (isForeignKeyConstraintPrismaError(error)) {
        throw NotFoundSKUException
      }
      if (isNotFoundPrismaError(error)) {
        throw NotFoundCartItemException
      }
      throw error
    }
  }

  async deleteCart(params: { userId: number; body: DeleteCartBodyType }): Promise<DeleteCartResType> {
    const { count } = await this.cartRepo.delete({
      userId: params.userId,
      cartItemIds: params.body.cartItemIds,
    })
    return { deletedCount: count }
  }
}
