import { Injectable } from '@nestjs/common'
import { PrismaService } from 'src/shared/services/prisma.service'
import {
  CreateProductTranslationBodyType,
  ProductTranslationType,
  ProductTranslationWithOwnerType,
  UpdateProductTranslationBodyType,
} from './product-translation.model'

@Injectable()
export class ProductTranslationRepo {
  constructor(private readonly prismaService: PrismaService) {}

  findByIdWithOwner(id: number): Promise<ProductTranslationWithOwnerType | null> {
    return this.prismaService.productTranslation.findUnique({
      where: { id, deletedAt: null, product: { deletedAt: null } },
      include: {
        product: {
          select: { createdById: true },
        },
      },
    })
  }

  findActiveProductOwnerById(productId: number): Promise<{ id: number; createdById: number } | null> {
    return this.prismaService.product.findUnique({
      where: { id: productId, deletedAt: null },
      select: { id: true, createdById: true },
    })
  }

  findActiveLanguageById(languageId: string): Promise<{ id: string } | null> {
    return this.prismaService.language.findUnique({
      where: { id: languageId, deletedAt: null },
      select: { id: true },
    })
  }

  create(params: {
    createdById: number | null
    data: CreateProductTranslationBodyType
  }): Promise<ProductTranslationType> {
    return this.prismaService.productTranslation.create({
      data: {
        ...params.data,
        createdById: params.createdById,
        updatedById: params.createdById,
      },
    })
  }

  update(params: {
    id: number
    updatedById: number
    data: UpdateProductTranslationBodyType
  }): Promise<ProductTranslationType> {
    return this.prismaService.productTranslation.update({
      where: { id: params.id, deletedAt: null, product: { deletedAt: null } },
      data: {
        ...params.data,
        updatedById: params.updatedById,
      },
    })
  }

  delete(params: { id: number; deletedById: number }, isHard?: boolean): Promise<ProductTranslationType> {
    return isHard
      ? this.prismaService.productTranslation.delete({
          where: { id: params.id },
        })
      : this.prismaService.productTranslation.update({
          where: {
            id: params.id,
            deletedAt: null,
            product: {
              deletedAt: null,
            },
          },
          data: {
            deletedAt: new Date(),
            deletedById: params.deletedById,
          },
        })
  }
}
