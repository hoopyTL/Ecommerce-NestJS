import { Module } from '@nestjs/common'
import { ManageProductController } from './manage-product.controller'
import { ManageProductService } from './manage-product.service'
import { ProductController } from './product.controller'
import { ProductRepo } from './product.repo'
import { ProductService } from './product.service'

@Module({
  controllers: [ProductController, ManageProductController],
  providers: [ProductService, ManageProductService, ProductRepo],
})
export class ProductModule {}
