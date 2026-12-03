import { Injectable } from '@nestjs/common'
import { PrismaService } from 'src/shared/services/prisma.service'
import {
  CategoryTranslationType,
  CreateCategoryTranslationBodyType,
  UpdateCategoryTranslationBodyType,
} from './category-translation.model'

@Injectable()
export class CategoryTranslationRepo {
  constructor(private readonly prismaService: PrismaService) {}

  findById(id: number): Promise<CategoryTranslationType | null> {
    return this.prismaService.categoryTranslation.findUnique({
      where: {
        id,
        deletedAt: null,
        category: {
          deletedAt: null,
        },
      },
    })
  }

  findActiveCategoryById(categoryId: number): Promise<{ id: number } | null> {
    return this.prismaService.category.findUnique({
      where: {
        id: categoryId,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    })
  }

  findActiveLanguageById(languageId: string): Promise<{ id: string } | null> {
    return this.prismaService.language.findUnique({
      where: {
        id: languageId,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    })
  }

  create(params: {
    createdById: number | null
    data: CreateCategoryTranslationBodyType
  }): Promise<CategoryTranslationType> {
    return this.prismaService.categoryTranslation.create({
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
    data: UpdateCategoryTranslationBodyType
  }): Promise<CategoryTranslationType> {
    return this.prismaService.categoryTranslation.update({
      where: {
        id: params.id,
        deletedAt: null,
        category: {
          deletedAt: null,
        },
      },
      data: {
        ...params.data,
        updatedById: params.updatedById,
      },
    })
  }

  delete(params: { id: number; deletedById: number }, isHard?: boolean): Promise<CategoryTranslationType> {
    return isHard
      ? this.prismaService.categoryTranslation.delete({
          where: { id: params.id },
        })
      : this.prismaService.categoryTranslation.update({
          where: {
            id: params.id,
            deletedAt: null,
            category: {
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
