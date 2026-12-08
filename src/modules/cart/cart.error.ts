import { BadRequestException, NotFoundException } from '@nestjs/common'

export const NotFoundSKUException = new NotFoundException('Error.NotFoundSKU')
export const NotFoundProductException = new NotFoundException('Error.NotFoundProduct')
export const NotFoundCartItemException = new NotFoundException('Error.NotFoundCartItem')
export const DifferentProductSKUException = new BadRequestException('Error.DifferentProductSKU')
export const OutOfStockSKUException = new BadRequestException('Error.OutOfStockSKU')
export const InvalidQuantityException = new BadRequestException('Error.InvalidQuantity')
export const CannotAddOwnProductToCartException = new BadRequestException('Error.CannotAddOwnProductToCart')
