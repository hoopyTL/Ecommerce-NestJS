import { BadRequestException, NotFoundException } from '@nestjs/common'

export const OrderNotFoundException = new NotFoundException('Error.OrderNotFound')
export const NotFoundCartItemException = new NotFoundException('Error.NotFoundCartItem')
export const NotFoundSKUException = new NotFoundException('Error.NotFoundSKU')
export const NotFoundProductException = new NotFoundException('Error.NotFoundProduct')

export const CannotOrderOwnProductException = new BadRequestException('Error.CannotOrderOwnProduct')
export const ShopNotAvailableException = new BadRequestException('Error.ShopNotAvailable')
export const SKUNotBelongToShopException = new BadRequestException('Error.SKUNotBelongToShop')
export const OutOfStockSKUException = new BadRequestException('Error.OutOfStockSKU')
export const CannotCancelOrderException = new BadRequestException('Error.CannotCancelOrder')
export const InvalidOrderStatusTransitionException = new BadRequestException('Error.InvalidOrderStatusTransition')
