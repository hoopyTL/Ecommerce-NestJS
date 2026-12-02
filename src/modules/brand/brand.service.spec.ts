import { Test, TestingModule } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { ALL_LANGUAGE_CODE } from 'src/shared/constants/other.constant'
import { NotFoundRecordException } from 'src/shared/error'
import { PrismaService } from 'src/shared/services/prisma.service'
import { BrandRepo } from './brand.repo'
import { BrandService } from './brand.service'

describe('BrandService & BrandRepo', () => {
  let service: BrandService
  let brandRepo: {
    list: jest.Mock
    findById: jest.Mock
    create: jest.Mock
    update: jest.Mock
    delete: jest.Mock
  }

  const now = new Date('2026-12-01T00:00:00.000Z')
  const sampleBrand = {
    id: 1,
    name: 'Apple',
    logo: 'https://cdn.example.com/apple.png',
    createdById: 10,
    updatedById: 10,
    deletedById: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  }

  beforeEach(async () => {
    brandRepo = {
      list: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BrandService,
        {
          provide: BrandRepo,
          useValue: brandRepo,
        },
      ],
    }).compile()

    service = module.get<BrandService>(BrandService)
  })

  it('delegates list with pagination and languageId', async () => {
    const expected = {
      data: [{ ...sampleBrand, brandTranslations: [] }],
      totalItems: 1,
      totalPages: 1,
      page: 1,
      limit: 10,
    }
    brandRepo.list.mockResolvedValue(expected)

    const result = await service.list({ page: 1, limit: 10 }, ALL_LANGUAGE_CODE)

    expect(brandRepo.list).toHaveBeenCalledWith({ page: 1, limit: 10 }, ALL_LANGUAGE_CODE)
    expect(result).toEqual(expected)
  })

  it('returns brand detail when found and throws NotFoundRecordException when missing', async () => {
    const detail = { ...sampleBrand, brandTranslations: [] }
    brandRepo.findById.mockResolvedValueOnce(detail).mockResolvedValueOnce(null)

    await expect(service.findById(1, 'vi')).resolves.toEqual(detail)
    await expect(service.findById(999, 'vi')).rejects.toBe(NotFoundRecordException)
  })

  it('creates a brand with createdById', async () => {
    brandRepo.create.mockResolvedValue(sampleBrand)

    const result = await service.create({
      data: { name: 'Apple', logo: 'https://cdn.example.com/apple.png' },
      createdById: 10,
    })

    expect(brandRepo.create).toHaveBeenCalledWith({
      data: { name: 'Apple', logo: 'https://cdn.example.com/apple.png' },
      createdById: 10,
    })
    expect(result).toEqual(sampleBrand)
  })

  it('updates brand and maps P2025 to NotFoundRecordException', async () => {
    brandRepo.update.mockResolvedValueOnce({ ...sampleBrand, name: 'Apple Inc.' })
    const updated = await service.update({
      id: 1,
      data: { name: 'Apple Inc.', logo: 'https://cdn.example.com/apple.png' },
      updatedById: 10,
    })
    expect(updated.name).toBe('Apple Inc.')

    const p2025 = new Prisma.PrismaClientKnownRequestError('Record not found', {
      code: 'P2025',
      clientVersion: '6.4.1',
    })
    brandRepo.update.mockRejectedValueOnce(p2025)

    await expect(
      service.update({
        id: 999,
        data: { name: 'Missing', logo: 'https://cdn.example.com/missing.png' },
        updatedById: 10,
      }),
    ).rejects.toBe(NotFoundRecordException)
  })

  it('soft deletes brand and maps P2025 to NotFoundRecordException', async () => {
    brandRepo.delete.mockResolvedValueOnce({ ...sampleBrand, deletedAt: now })
    await expect(service.delete({ id: 1, deletedById: 10 })).resolves.toEqual({
      message: 'Delete successfully',
    })

    const p2025 = new Prisma.PrismaClientKnownRequestError('Record not found', {
      code: 'P2025',
      clientVersion: '6.4.1',
    })
    brandRepo.delete.mockRejectedValueOnce(p2025)

    await expect(service.delete({ id: 999, deletedById: 10 })).rejects.toBe(NotFoundRecordException)
  })

  describe('BrandRepo.delete transaction rollback', () => {
    it('propagates error to roll back $transaction when cascade updateMany fails', async () => {
      const txBrandUpdate = jest.fn().mockResolvedValue({ ...sampleBrand, deletedAt: now })
      const txTranslationUpdateMany = jest.fn().mockRejectedValue(new Error('Simulated DB failure mid-transaction'))

      const prismaMock = {
        $transaction: jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
          return cb({
            brand: { update: txBrandUpdate },
            brandTranslation: { updateMany: txTranslationUpdateMany },
          })
        }),
      } as unknown as PrismaService

      const realRepo = new BrandRepo(prismaMock)

      await expect(realRepo.delete({ id: 1, deletedById: 10 })).rejects.toThrow('Simulated DB failure mid-transaction')
      expect(txBrandUpdate).toHaveBeenCalledTimes(1)
      expect(txTranslationUpdateMany).toHaveBeenCalledTimes(1)
    })
  })
})
