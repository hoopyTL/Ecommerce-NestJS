import { Test, TestingModule } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { ALL_LANGUAGE_CODE } from 'src/shared/constants/other.constant'
import { NotFoundRecordException } from 'src/shared/error'
import { PrismaService } from 'src/shared/services/prisma.service'
import {
  CategoryCannotBeItsOwnParentException,
  CategoryHasChildrenCannotHaveParentException,
  MaxCategoryDepthExceededException,
} from './category.error'
import { CategoryRepo } from './category.repo'
import { CategoryService } from './category.service'

describe('CategoryService & CategoryRepo', () => {
  let service: CategoryService
  let categoryRepo: {
    findAll: jest.Mock
    findById: jest.Mock
    findActiveById: jest.Mock
    findFirstActiveChild: jest.Mock
    create: jest.Mock
    update: jest.Mock
    delete: jest.Mock
  }

  const now = new Date('2026-12-04T00:00:00.000Z')
  const sampleRootCategory = {
    id: 1,
    name: 'Electronics',
    logo: null,
    parentCategoryId: null,
    createdById: 10,
    updatedById: 10,
    deletedById: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  }
  const sampleChildCategory = {
    ...sampleRootCategory,
    id: 2,
    name: 'Smartphones',
    logo: 'https://cdn.example.com/smartphones.png',
    parentCategoryId: 1,
  }

  beforeEach(async () => {
    categoryRepo = {
      findAll: jest.fn(),
      findById: jest.fn(),
      findActiveById: jest.fn(),
      findFirstActiveChild: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CategoryService,
        {
          provide: CategoryRepo,
          useValue: categoryRepo,
        },
      ],
    }).compile()

    service = module.get<CategoryService>(CategoryService)
  })

  it('delegates findAll with optional parentCategoryId and languageId', async () => {
    const expectedRoots = {
      data: [{ ...sampleRootCategory, categoryTranslations: [] }],
      totalItems: 1,
    }
    categoryRepo.findAll.mockResolvedValueOnce(expectedRoots)

    const rootResult = await service.findAll({ languageId: 'vi' })
    expect(categoryRepo.findAll).toHaveBeenCalledWith({ languageId: 'vi' })
    expect(rootResult).toEqual(expectedRoots)

    const expectedChildren = {
      data: [{ ...sampleChildCategory, categoryTranslations: [] }],
      totalItems: 1,
    }
    categoryRepo.findAll.mockResolvedValueOnce(expectedChildren)

    const childResult = await service.findAll({ parentCategoryId: 1, languageId: ALL_LANGUAGE_CODE })
    expect(categoryRepo.findAll).toHaveBeenCalledWith({ parentCategoryId: 1, languageId: ALL_LANGUAGE_CODE })
    expect(childResult).toEqual(expectedChildren)
  })

  it('returns category detail when found and throws NotFoundRecordException when missing', async () => {
    const detail = { ...sampleRootCategory, categoryTranslations: [] }
    categoryRepo.findById.mockResolvedValueOnce(detail).mockResolvedValueOnce(null)

    await expect(service.findById(1, 'vi')).resolves.toEqual(detail)
    await expect(service.findById(999, 'vi')).rejects.toBe(NotFoundRecordException)
  })

  describe('create', () => {
    it('creates a root category without querying parent', async () => {
      categoryRepo.create.mockResolvedValue(sampleRootCategory)

      const result = await service.create({
        data: { name: 'Electronics', logo: null },
        createdById: 10,
      })

      expect(categoryRepo.findActiveById).not.toHaveBeenCalled()
      expect(categoryRepo.create).toHaveBeenCalledWith({
        data: { name: 'Electronics', logo: null },
        createdById: 10,
      })
      expect(result).toEqual(sampleRootCategory)
    })

    it('creates a child category when parent is an active level-1 category', async () => {
      categoryRepo.findActiveById.mockResolvedValue({ id: 1, parentCategoryId: null })
      categoryRepo.create.mockResolvedValue(sampleChildCategory)

      const result = await service.create({
        data: { name: 'Smartphones', logo: 'https://cdn.example.com/smartphones.png', parentCategoryId: 1 },
        createdById: 10,
      })

      expect(categoryRepo.findActiveById).toHaveBeenCalledWith(1)
      expect(result).toEqual(sampleChildCategory)
    })

    it('throws NotFoundRecordException when parent category is missing or soft-deleted', async () => {
      categoryRepo.findActiveById.mockResolvedValue(null)

      await expect(
        service.create({
          data: { name: 'Orphan', parentCategoryId: 999 },
          createdById: 10,
        }),
      ).rejects.toBe(NotFoundRecordException)
      expect(categoryRepo.create).not.toHaveBeenCalled()
    })

    it('throws MaxCategoryDepthExceededException when parent is already a level-2 category', async () => {
      categoryRepo.findActiveById.mockResolvedValue({ id: 2, parentCategoryId: 1 })

      await expect(
        service.create({
          data: { name: 'Level 3', parentCategoryId: 2 },
          createdById: 10,
        }),
      ).rejects.toBe(MaxCategoryDepthExceededException)
      expect(categoryRepo.create).not.toHaveBeenCalled()
    })

    it('maps P2003 foreign key error to NotFoundRecordException', async () => {
      categoryRepo.findActiveById.mockResolvedValue({ id: 1, parentCategoryId: null })
      const p2003 = new Prisma.PrismaClientKnownRequestError('FK constraint', {
        code: 'P2003',
        clientVersion: '6.4.1',
      })
      categoryRepo.create.mockRejectedValueOnce(p2003)

      await expect(
        service.create({
          data: { name: 'Race Child', parentCategoryId: 1 },
          createdById: 10,
        }),
      ).rejects.toBe(NotFoundRecordException)
    })
  })

  describe('update', () => {
    it('updates category without hierarchy check when parentCategoryId is null', async () => {
      categoryRepo.update.mockResolvedValueOnce({ ...sampleChildCategory, parentCategoryId: null })

      const updated = await service.update({
        id: 2,
        data: { name: 'Smartphones', parentCategoryId: null },
        updatedById: 10,
      })

      expect(categoryRepo.findActiveById).not.toHaveBeenCalled()
      expect(categoryRepo.findFirstActiveChild).not.toHaveBeenCalled()
      expect(updated.parentCategoryId).toBeNull()
    })

    it('updates child category without hierarchy check when parentCategoryId and logo are omitted', async () => {
      categoryRepo.update.mockResolvedValueOnce({ ...sampleChildCategory, name: 'Child Renamed' })

      const updated = await service.update({
        id: 2,
        data: { name: 'Child Renamed' },
        updatedById: 10,
      })

      expect(categoryRepo.findActiveById).not.toHaveBeenCalled()
      expect(categoryRepo.findFirstActiveChild).not.toHaveBeenCalled()
      expect(categoryRepo.update).toHaveBeenCalledWith({
        id: 2,
        data: { name: 'Child Renamed' },
        updatedById: 10,
      })
      expect(updated.name).toBe('Child Renamed')
      expect(updated.parentCategoryId).toBe(1)
      expect(updated.logo).toBe('https://cdn.example.com/smartphones.png')
    })

    it('throws CategoryCannotBeItsOwnParentException when parentCategoryId equals id', async () => {
      await expect(
        service.update({
          id: 1,
          data: { name: 'Self Parent', parentCategoryId: 1 },
          updatedById: 10,
        }),
      ).rejects.toBe(CategoryCannotBeItsOwnParentException)

      expect(categoryRepo.findActiveById).not.toHaveBeenCalled()
      expect(categoryRepo.update).not.toHaveBeenCalled()
    })

    it('throws NotFoundRecordException when target parent is missing or soft-deleted', async () => {
      categoryRepo.findActiveById.mockResolvedValue(null)
      categoryRepo.findFirstActiveChild.mockResolvedValue(null)

      await expect(
        service.update({
          id: 2,
          data: { name: 'Moved', parentCategoryId: 999 },
          updatedById: 10,
        }),
      ).rejects.toBe(NotFoundRecordException)
      expect(categoryRepo.update).not.toHaveBeenCalled()
    })

    it('throws MaxCategoryDepthExceededException when target parent is already level 2', async () => {
      categoryRepo.findActiveById.mockResolvedValue({ id: 3, parentCategoryId: 1 })
      categoryRepo.findFirstActiveChild.mockResolvedValue(null)

      await expect(
        service.update({
          id: 2,
          data: { name: 'Level 3', parentCategoryId: 3 },
          updatedById: 10,
        }),
      ).rejects.toBe(MaxCategoryDepthExceededException)
      expect(categoryRepo.update).not.toHaveBeenCalled()
    })

    it('throws CategoryHasChildrenCannotHaveParentException when node has active children', async () => {
      categoryRepo.findActiveById.mockResolvedValue({ id: 5, parentCategoryId: null })
      categoryRepo.findFirstActiveChild.mockResolvedValue({ id: 2 })

      await expect(
        service.update({
          id: 1,
          data: { name: 'Demote Root', parentCategoryId: 5 },
          updatedById: 10,
        }),
      ).rejects.toBe(CategoryHasChildrenCannotHaveParentException)
      expect(categoryRepo.update).not.toHaveBeenCalled()
    })

    it('maps P2025 and P2003 to NotFoundRecordException', async () => {
      const p2025 = new Prisma.PrismaClientKnownRequestError('Record not found', {
        code: 'P2025',
        clientVersion: '6.4.1',
      })
      categoryRepo.update.mockRejectedValueOnce(p2025)

      await expect(
        service.update({
          id: 999,
          data: { name: 'Missing' },
          updatedById: 10,
        }),
      ).rejects.toBe(NotFoundRecordException)

      categoryRepo.findActiveById.mockResolvedValue({ id: 1, parentCategoryId: null })
      categoryRepo.findFirstActiveChild.mockResolvedValue(null)
      const p2003 = new Prisma.PrismaClientKnownRequestError('FK constraint', {
        code: 'P2003',
        clientVersion: '6.4.1',
      })
      categoryRepo.update.mockRejectedValueOnce(p2003)

      await expect(
        service.update({
          id: 2,
          data: { name: 'Race Parent', parentCategoryId: 1 },
          updatedById: 10,
        }),
      ).rejects.toBe(NotFoundRecordException)
    })
  })

  describe('delete', () => {
    it('soft deletes category and maps P2025 to NotFoundRecordException', async () => {
      categoryRepo.delete.mockResolvedValueOnce({ ...sampleRootCategory, deletedAt: now })
      await expect(service.delete({ id: 1, deletedById: 10 })).resolves.toEqual({
        message: 'Delete successfully',
      })

      const p2025 = new Prisma.PrismaClientKnownRequestError('Record not found', {
        code: 'P2025',
        clientVersion: '6.4.1',
      })
      categoryRepo.delete.mockRejectedValueOnce(p2025)

      await expect(service.delete({ id: 999, deletedById: 10 })).rejects.toBe(NotFoundRecordException)
    })
  })

  describe('CategoryRepo.update partial payload', () => {
    it('sends only { name, updatedById } without parentCategoryId or logo keys when omitted', async () => {
      const prismaUpdate = jest.fn().mockResolvedValue({ ...sampleChildCategory, name: 'Child Renamed' })
      const prismaMock = {
        category: { update: prismaUpdate },
      } as unknown as PrismaService

      const realRepo = new CategoryRepo(prismaMock)
      await realRepo.update({
        id: 2,
        updatedById: 10,
        data: { name: 'Child Renamed' },
      })

      expect(prismaUpdate).toHaveBeenCalledTimes(1)
      const callArg = (prismaUpdate.mock.calls[0] as [{ where: unknown; data: Record<string, unknown> }])[0]
      expect(callArg.where).toEqual({ id: 2, deletedAt: null })
      expect(callArg.data).toEqual({ name: 'Child Renamed', updatedById: 10 })
      expect('parentCategoryId' in callArg.data).toBe(false)
      expect('logo' in callArg.data).toBe(false)
    })
  })

  describe('CategoryRepo.delete cascade & transaction rollback', () => {
    it('soft deletes parent, queries active childIds first, batch deletes children and translations [id, ...childIds]', async () => {
      const callOrder: string[] = []
      const txCategoryUpdate = jest.fn().mockImplementation(() => {
        callOrder.push('category.update')
        return Promise.resolve({ ...sampleRootCategory, deletedAt: now })
      })
      const txCategoryFindMany = jest.fn().mockImplementation(() => {
        callOrder.push('category.findMany')
        return Promise.resolve([{ id: 2 }, { id: 3 }])
      })
      const txCategoryUpdateMany = jest.fn().mockImplementation(() => {
        callOrder.push('category.updateMany')
        return Promise.resolve({ count: 2 })
      })
      const txTranslationUpdateMany = jest.fn().mockImplementation(() => {
        callOrder.push('categoryTranslation.updateMany')
        return Promise.resolve({ count: 4 })
      })

      const prismaMock = {
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
          cb({
            category: {
              update: txCategoryUpdate,
              findMany: txCategoryFindMany,
              updateMany: txCategoryUpdateMany,
            },
            categoryTranslation: {
              updateMany: txTranslationUpdateMany,
            },
          }),
        ),
      } as unknown as PrismaService

      const realRepo = new CategoryRepo(prismaMock)
      const deleted = await realRepo.delete({ id: 1, deletedById: 10 })

      expect(deleted.id).toBe(1)
      expect(callOrder).toEqual([
        'category.update',
        'category.findMany',
        'category.updateMany',
        'categoryTranslation.updateMany',
      ])
      const parentUpdateArg = (
        txCategoryUpdate.mock.calls[0] as [{ data: { deletedAt: Date; deletedById: number } }]
      )[0]
      expect(parentUpdateArg.data.deletedAt).toBeInstanceOf(Date)
      expect(txCategoryUpdateMany).toHaveBeenCalledWith({
        where: { id: { in: [2, 3] }, deletedAt: null },
        data: { deletedAt: parentUpdateArg.data.deletedAt, deletedById: 10 },
      })
      expect(txTranslationUpdateMany).toHaveBeenCalledWith({
        where: { categoryId: { in: [1, 2, 3] }, deletedAt: null },
        data: { deletedAt: parentUpdateArg.data.deletedAt, deletedById: 10 },
      })
    })

    it('skips children batch update when deleting a leaf category with no active children', async () => {
      const txCategoryUpdate = jest.fn().mockResolvedValue({ ...sampleChildCategory, deletedAt: now })
      const txCategoryFindMany = jest.fn().mockResolvedValue([])
      const txCategoryUpdateMany = jest.fn()
      const txTranslationUpdateMany = jest.fn().mockResolvedValue({ count: 1 })

      const prismaMock = {
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
          cb({
            category: {
              update: txCategoryUpdate,
              findMany: txCategoryFindMany,
              updateMany: txCategoryUpdateMany,
            },
            categoryTranslation: {
              updateMany: txTranslationUpdateMany,
            },
          }),
        ),
      } as unknown as PrismaService

      const realRepo = new CategoryRepo(prismaMock)
      await realRepo.delete({ id: 2, deletedById: 10 })

      const leafUpdateArg = (txCategoryUpdate.mock.calls[0] as [{ data: { deletedAt: Date; deletedById: number } }])[0]
      expect(leafUpdateArg.data.deletedAt).toBeInstanceOf(Date)
      expect(txCategoryUpdateMany).not.toHaveBeenCalled()
      expect(txTranslationUpdateMany).toHaveBeenCalledWith({
        where: { categoryId: { in: [2] }, deletedAt: null },
        data: { deletedAt: leafUpdateArg.data.deletedAt, deletedById: 10 },
      })
    })

    it('propagates error to roll back $transaction when children updateMany fails mid-transaction', async () => {
      const txCategoryUpdate = jest.fn().mockResolvedValue({ ...sampleRootCategory, deletedAt: now })
      const txCategoryFindMany = jest.fn().mockResolvedValue([{ id: 2 }])
      const txCategoryUpdateMany = jest.fn().mockRejectedValue(new Error('Simulated children updateMany failure'))
      const txTranslationUpdateMany = jest.fn()

      const prismaMock = {
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
          cb({
            category: {
              update: txCategoryUpdate,
              findMany: txCategoryFindMany,
              updateMany: txCategoryUpdateMany,
            },
            categoryTranslation: {
              updateMany: txTranslationUpdateMany,
            },
          }),
        ),
      } as unknown as PrismaService

      const realRepo = new CategoryRepo(prismaMock)

      await expect(realRepo.delete({ id: 1, deletedById: 10 })).rejects.toThrow('Simulated children updateMany failure')
      expect(txCategoryUpdate).toHaveBeenCalledTimes(1)
      expect(txCategoryFindMany).toHaveBeenCalledTimes(1)
      expect(txCategoryUpdateMany).toHaveBeenCalledTimes(1)
      expect(txTranslationUpdateMany).not.toHaveBeenCalled()
    })

    it('propagates error to roll back $transaction when translations updateMany fails mid-transaction', async () => {
      const txCategoryUpdate = jest.fn().mockResolvedValue({ ...sampleRootCategory, deletedAt: now })
      const txCategoryFindMany = jest.fn().mockResolvedValue([{ id: 2 }])
      const txCategoryUpdateMany = jest.fn().mockResolvedValue({ count: 1 })
      const txTranslationUpdateMany = jest.fn().mockRejectedValue(new Error('Simulated DB failure mid-transaction'))

      const prismaMock = {
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
          cb({
            category: {
              update: txCategoryUpdate,
              findMany: txCategoryFindMany,
              updateMany: txCategoryUpdateMany,
            },
            categoryTranslation: {
              updateMany: txTranslationUpdateMany,
            },
          }),
        ),
      } as unknown as PrismaService

      const realRepo = new CategoryRepo(prismaMock)

      await expect(realRepo.delete({ id: 1, deletedById: 10 })).rejects.toThrow('Simulated DB failure mid-transaction')
      expect(txCategoryUpdate).toHaveBeenCalledTimes(1)
      expect(txCategoryFindMany).toHaveBeenCalledTimes(1)
      expect(txCategoryUpdateMany).toHaveBeenCalledTimes(1)
      expect(txTranslationUpdateMany).toHaveBeenCalledTimes(1)
    })
  })
})
