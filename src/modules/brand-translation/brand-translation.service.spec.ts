import { Test, TestingModule } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { NotFoundRecordException } from 'src/shared/error'
import { BrandTranslationAlreadyExistsException } from './brand-translation.error'
import { BrandTranslationRepo } from './brand-translation.repo'
import { BrandTranslationService } from './brand-translation.service'

describe('BrandTranslationService', () => {
  let service: BrandTranslationService
  let repo: {
    findById: jest.Mock
    findActiveBrandById: jest.Mock
    findActiveLanguageById: jest.Mock
    create: jest.Mock
    update: jest.Mock
    delete: jest.Mock
  }

  const now = new Date('2026-12-01T00:00:00.000Z')
  const sampleTranslation = {
    id: 1,
    brandId: 1,
    languageId: 'vi',
    name: 'Táo Khuyết',
    description: 'Thương hiệu công nghệ',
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
      findActiveBrandById: jest.fn(),
      findActiveLanguageById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BrandTranslationService,
        {
          provide: BrandTranslationRepo,
          useValue: repo,
        },
      ],
    }).compile()

    service = module.get<BrandTranslationService>(BrandTranslationService)
  })

  it('finds translation by id or throws NotFoundRecordException', async () => {
    repo.findById.mockResolvedValueOnce(sampleTranslation).mockResolvedValueOnce(null)

    await expect(service.findById(1)).resolves.toEqual(sampleTranslation)
    await expect(service.findById(999)).rejects.toBe(NotFoundRecordException)
  })

  it('creates translation when brand and language are active', async () => {
    repo.findActiveBrandById.mockResolvedValue({ id: 1 })
    repo.findActiveLanguageById.mockResolvedValue({ id: 'vi' })
    repo.create.mockResolvedValue(sampleTranslation)

    const result = await service.create({
      data: { brandId: 1, languageId: 'vi', name: 'Táo Khuyết', description: 'Thương hiệu công nghệ' },
      createdById: 10,
    })

    expect(result).toEqual(sampleTranslation)
  })

  it('throws NotFoundRecordException when brand or language is soft-deleted or missing', async () => {
    repo.findActiveBrandById.mockResolvedValueOnce(null)
    repo.findActiveLanguageById.mockResolvedValueOnce({ id: 'vi' })

    await expect(
      service.create({
        data: { brandId: 1, languageId: 'vi', name: 'Táo Khuyết', description: 'Desc' },
        createdById: 10,
      }),
    ).rejects.toBe(NotFoundRecordException)
    expect(repo.create).not.toHaveBeenCalled()

    repo.findActiveBrandById.mockResolvedValueOnce({ id: 1 })
    repo.findActiveLanguageById.mockResolvedValueOnce(null)

    await expect(
      service.update({
        id: 1,
        data: { brandId: 1, languageId: 'xx', name: 'Táo Khuyết', description: 'Desc' },
        updatedById: 10,
      }),
    ).rejects.toBe(NotFoundRecordException)
    expect(repo.update).not.toHaveBeenCalled()
  })

  it('maps P2002 to BrandTranslationAlreadyExistsException and P2003 to NotFoundRecordException', async () => {
    repo.findActiveBrandById.mockResolvedValue({ id: 1 })
    repo.findActiveLanguageById.mockResolvedValue({ id: 'vi' })

    const p2002 = new Prisma.PrismaClientKnownRequestError('Unique constraint', {
      code: 'P2002',
      clientVersion: '6.4.1',
    })
    repo.create.mockRejectedValueOnce(p2002)

    await expect(
      service.create({
        data: { brandId: 1, languageId: 'vi', name: 'Táo Khuyết', description: 'Desc' },
        createdById: 10,
      }),
    ).rejects.toBe(BrandTranslationAlreadyExistsException)

    const p2003 = new Prisma.PrismaClientKnownRequestError('FK constraint', {
      code: 'P2003',
      clientVersion: '6.4.1',
    })
    repo.create.mockRejectedValueOnce(p2003)

    await expect(
      service.create({
        data: { brandId: 1, languageId: 'vi', name: 'Táo Khuyết', description: 'Desc' },
        createdById: 10,
      }),
    ).rejects.toBe(NotFoundRecordException)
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
