import { Test, TestingModule } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { NotFoundRecordException } from 'src/shared/error'
import { PrismaService } from 'src/shared/services/prisma.service'
import { CategoryTranslationAlreadyExistsException } from './category-translation.error'
import { CategoryTranslationRepo } from './category-translation.repo'
import { CategoryTranslationService } from './category-translation.service'

describe('CategoryTranslationService & CategoryTranslationRepo', () => {
  let service: CategoryTranslationService
  let repo: {
    findById: jest.Mock
    findActiveCategoryById: jest.Mock
    findActiveLanguageById: jest.Mock
    create: jest.Mock
    update: jest.Mock
    delete: jest.Mock
  }

  const now = new Date('2026-12-04T00:00:00.000Z')
  const sampleTranslation = {
    id: 1,
    categoryId: 1,
    languageId: 'vi',
    name: 'Dien tu',
    description: 'Danh muc thiet bi dien tu',
    createdById: 10,
    updatedById: 10,
    deletedById: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  }

  beforeEach(async () => {
    repo = {
      findById: jest.fn(),
      findActiveCategoryById: jest.fn(),
      findActiveLanguageById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CategoryTranslationService,
        {
          provide: CategoryTranslationRepo,
          useValue: repo,
        },
      ],
    }).compile()

    service = module.get<CategoryTranslationService>(CategoryTranslationService)
  })

  it('finds translation by id or throws NotFoundRecordException', async () => {
    repo.findById.mockResolvedValueOnce(sampleTranslation).mockResolvedValueOnce(null)

    await expect(service.findById(1)).resolves.toEqual(sampleTranslation)
    await expect(service.findById(999)).rejects.toBe(NotFoundRecordException)
  })

  it('filters active parent category in CategoryTranslationRepo.findById', async () => {
    const findUnique = jest.fn().mockResolvedValue(sampleTranslation)
    const prismaMock = {
      categoryTranslation: { findUnique },
    } as unknown as PrismaService

    const realRepo = new CategoryTranslationRepo(prismaMock)
    const result = await realRepo.findById(1)

    expect(findUnique).toHaveBeenCalledWith({
      where: {
        id: 1,
        deletedAt: null,
        category: {
          deletedAt: null,
        },
      },
    })
    expect(result).toEqual(sampleTranslation)
  })

  it('creates translation when category and language are active', async () => {
    repo.findActiveCategoryById.mockResolvedValue({ id: 1 })
    repo.findActiveLanguageById.mockResolvedValue({ id: 'vi' })
    repo.create.mockResolvedValue(sampleTranslation)

    const result = await service.create({
      data: { categoryId: 1, languageId: 'vi', name: 'Dien tu', description: 'Danh muc thiet bi dien tu' },
      createdById: 10,
    })

    expect(result).toEqual(sampleTranslation)
  })

  it('throws NotFoundRecordException when category or language is soft-deleted or missing', async () => {
    repo.findActiveCategoryById.mockResolvedValueOnce(null)
    repo.findActiveLanguageById.mockResolvedValueOnce({ id: 'vi' })

    await expect(
      service.create({
        data: { categoryId: 1, languageId: 'vi', name: 'Dien tu', description: 'Desc' },
        createdById: 10,
      }),
    ).rejects.toBe(NotFoundRecordException)
    expect(repo.create).not.toHaveBeenCalled()

    repo.findActiveCategoryById.mockResolvedValueOnce({ id: 1 })
    repo.findActiveLanguageById.mockResolvedValueOnce(null)

    await expect(
      service.update({
        id: 1,
        data: { categoryId: 1, languageId: 'xx', name: 'Dien tu', description: 'Desc' },
        updatedById: 10,
      }),
    ).rejects.toBe(NotFoundRecordException)
    expect(repo.update).not.toHaveBeenCalled()
  })

  it('maps P2002 to CategoryTranslationAlreadyExistsException and P2003/P2025 to NotFoundRecordException', async () => {
    repo.findActiveCategoryById.mockResolvedValue({ id: 1 })
    repo.findActiveLanguageById.mockResolvedValue({ id: 'vi' })

    const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint', {
      code: 'P2002',
      clientVersion: '6.4.1',
    })
    repo.create.mockRejectedValueOnce(p2002)

    await expect(
      service.create({
        data: { categoryId: 1, languageId: 'vi', name: 'Dien tu', description: 'Desc' },
        createdById: 10,
      }),
    ).rejects.toBe(CategoryTranslationAlreadyExistsException)

    const p2003 = new Prisma.PrismaClientKnownRequestError('FK constraint', {
      code: 'P2003',
      clientVersion: '6.4.1',
    })
    repo.create.mockRejectedValueOnce(p2003)

    await expect(
      service.create({
        data: { categoryId: 1, languageId: 'vi', name: 'Dien tu', description: 'Desc' },
        createdById: 10,
      }),
    ).rejects.toBe(NotFoundRecordException)

    const p2025 = new Prisma.PrismaClientKnownRequestError('Record not found', {
      code: 'P2025',
      clientVersion: '6.4.1',
    })
    repo.update.mockRejectedValueOnce(p2025)

    await expect(
      service.update({
        id: 999,
        data: { categoryId: 1, languageId: 'vi', name: 'Dien tu', description: 'Desc' },
        updatedById: 10,
      }),
    ).rejects.toBe(NotFoundRecordException)

    repo.update.mockRejectedValueOnce(p2002)

    await expect(
      service.update({
        id: 1,
        data: { categoryId: 1, languageId: 'vi', name: 'Dien tu', description: 'Desc' },
        updatedById: 10,
      }),
    ).rejects.toBe(CategoryTranslationAlreadyExistsException)
  })

  it('deletes translation and maps P2025 to NotFoundRecordException', async () => {
    repo.delete.mockResolvedValueOnce({ ...sampleTranslation, deletedAt: now })
    await expect(service.delete({ id: 1, deletedById: 10 })).resolves.toEqual({
      message: 'Delete successfully',
    })

    const p2025 = new Prisma.PrismaClientKnownRequestError('Record not found', {
      code: 'P2025',
      clientVersion: '6.4.1',
    })
    repo.delete.mockRejectedValueOnce(p2025)

    await expect(service.delete({ id: 999, deletedById: 10 })).rejects.toBe(NotFoundRecordException)
  })
})
