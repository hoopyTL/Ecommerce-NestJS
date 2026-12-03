import { Injectable } from '@nestjs/common'
import { ALL_LANGUAGE_CODE } from 'src/shared/constants/other.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import {
  CategoryIncludeTranslationType,
  CategoryType,
  CreateCategoryBodyType,
  GetAllCategoriesResType,
  UpdateCategoryBodyType,
} from './category.model'

@Injectable()
export class CategoryRepo {
  constructor(private readonly prismaService: PrismaService) {}

  async findAll({
    parentCategoryId,
    languageId,
  }: {
    parentCategoryId?: number
    languageId: string
  }): Promise<GetAllCategoriesResType> {
    const data = await this.prismaService.category.findMany({
      where: {
        deletedAt: null,
        parentCategoryId: parentCategoryId ?? null,
      },
      orderBy: { createdAt: 'desc' },
      include: {
        categoryTranslations: {
          where: languageId === ALL_LANGUAGE_CODE ? { deletedAt: null } : { languageId, deletedAt: null },
        },
      },
    })

    return {
      data,
      totalItems: data.length,
    }
  }

  findById(id: number, languageId: string): Promise<CategoryIncludeTranslationType | null> {
    return this.prismaService.category.findUnique({
      where: { id, deletedAt: null },
      include: {
        categoryTranslations: {
          where: languageId === ALL_LANGUAGE_CODE ? { deletedAt: null } : { languageId, deletedAt: null },
        },
      },
    })
  }

  findActiveById(id: number): Promise<{ id: number; parentCategoryId: number | null } | null> {
    return this.prismaService.category.findUnique({
      where: { id, deletedAt: null },
      select: {
        id: true,
        parentCategoryId: true,
      },
    })
  }

  findFirstActiveChild(parentCategoryId: number): Promise<{ id: number } | null> {
    return this.prismaService.category.findFirst({
      where: { parentCategoryId, deletedAt: null },
      select: {
        id: true,
      },
    })
  }

  create(params: { createdById: number | null; data: CreateCategoryBodyType }): Promise<CategoryType> {
    return this.prismaService.category.create({
      data: {
        ...params.data,
        createdById: params.createdById,
        updatedById: params.createdById,
      },
    })
  }

  update(params: { id: number; updatedById: number; data: UpdateCategoryBodyType }): Promise<CategoryType> {
    return this.prismaService.category.update({
      where: { id: params.id, deletedAt: null },
      data: {
        ...params.data,
        updatedById: params.updatedById,
      },
    })
  }

  delete(params: { id: number; deletedById: number }, isHard?: boolean): Promise<CategoryType> {
    return isHard
      ? this.prismaService.category.delete({ where: { id: params.id } })
      : this.prismaService.$transaction(async (tx) => {
          const now = new Date()

          const deletedCategory = await tx.category.update({
            where: { id: params.id, deletedAt: null },
            data: { deletedAt: now, deletedById: params.deletedById },
          })

          const children = await tx.category.findMany({
            where: { parentCategoryId: params.id, deletedAt: null },
            select: { id: true },
          })
          const childIds = children.map((child) => child.id)

          if (childIds.length > 0) {
            await tx.category.updateMany({
              where: { id: { in: childIds }, deletedAt: null },
              data: { deletedAt: now, deletedById: params.deletedById },
            })
          }

          await tx.categoryTranslation.updateMany({
            where: {
              categoryId: { in: [params.id, ...childIds] },
              deletedAt: null,
            },
            data: {
              deletedAt: now,
              deletedById: params.deletedById,
            },
          })

          return deletedCategory
        })
  }
}
