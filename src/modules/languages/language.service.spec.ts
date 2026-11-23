import { NotFoundException, UnprocessableEntityException } from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { LanguageRepo } from './language.repo'
import { LanguageService } from './language.service'

describe('LanguageService', () => {
  let service: LanguageService
  let languageRepo: jest.Mocked<LanguageRepo>

  const mockLanguage = {
    id: 'vi',
    name: 'Tiếng Việt',
    createdById: 1,
    updatedById: 1,
    deletedById: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }

  const createPrismaKnownError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError('Prisma error', {
      code,
      clientVersion: '6.0.0',
    })

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LanguageService,
        {
          provide: LanguageRepo,
          useValue: {
            findAll: jest.fn(),
            findById: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
            delete: jest.fn(),
          },
        },
      ],
    }).compile()

    service = module.get<LanguageService>(LanguageService)
    languageRepo = module.get(LanguageRepo)
  })

  describe('findAll', () => {
    it('should return all languages with totalItems', async () => {
      languageRepo.findAll.mockResolvedValue([mockLanguage])

      const result = await service.findAll()

      expect(result).toEqual({
        data: [mockLanguage],
        totalItems: 1,
      })
      expect(languageRepo.findAll.mock.calls.length).toBe(1)
    })
  })

  describe('findById', () => {
    it('should return language detail when found', async () => {
      languageRepo.findById.mockResolvedValue(mockLanguage)

      const result = await service.findById('vi')

      expect(result).toEqual(mockLanguage)
      expect(languageRepo.findById.mock.calls[0][0]).toBe('vi')
    })

    it('should throw NotFoundException when language does not exist', async () => {
      languageRepo.findById.mockResolvedValue(null)

      await expect(service.findById('fr')).rejects.toThrow(NotFoundException)
    })
  })

  describe('create', () => {
    it('should create and return a new language', async () => {
      languageRepo.create.mockResolvedValue(mockLanguage)

      const result = await service.create({
        createdById: 1,
        data: { id: 'vi', name: 'Tiếng Việt' },
      })

      expect(result).toEqual(mockLanguage)
      expect(languageRepo.create.mock.calls[0][0]).toEqual({
        createdById: 1,
        data: { id: 'vi', name: 'Tiếng Việt' },
      })
    })

    it('should throw UnprocessableEntityException when language id already exists (P2002)', async () => {
      languageRepo.create.mockRejectedValue(createPrismaKnownError('P2002'))

      await expect(
        service.create({
          createdById: 1,
          data: { id: 'vi', name: 'Tiếng Việt' },
        }),
      ).rejects.toThrow(UnprocessableEntityException)
    })

    it('should rethrow unknown errors', async () => {
      const unknownError = new Error('DB connection failed')
      languageRepo.create.mockRejectedValue(unknownError)

      await expect(
        service.create({
          createdById: 1,
          data: { id: 'vi', name: 'Tiếng Việt' },
        }),
      ).rejects.toThrow('DB connection failed')
    })
  })

  describe('update', () => {
    it('should update and return the language', async () => {
      const updated = { ...mockLanguage, name: 'Vietnamese', updatedById: 2 }
      languageRepo.update.mockResolvedValue(updated)

      const result = await service.update({
        id: 'vi',
        updatedById: 2,
        data: { name: 'Vietnamese' },
      })

      expect(result).toEqual(updated)
      expect(languageRepo.update.mock.calls[0][0]).toEqual({
        id: 'vi',
        updatedById: 2,
        data: { name: 'Vietnamese' },
      })
    })

    it('should throw NotFoundException when language to update does not exist (P2025)', async () => {
      languageRepo.update.mockRejectedValue(createPrismaKnownError('P2025'))

      await expect(
        service.update({
          id: 'fr',
          updatedById: 2,
          data: { name: 'French' },
        }),
      ).rejects.toThrow(NotFoundException)
    })

    it('should rethrow unknown errors', async () => {
      languageRepo.update.mockRejectedValue(new Error('Unexpected failure'))

      await expect(
        service.update({
          id: 'vi',
          updatedById: 2,
          data: { name: 'Vietnamese' },
        }),
      ).rejects.toThrow('Unexpected failure')
    })
  })

  describe('delete', () => {
    it('should hard delete the language and return success message', async () => {
      languageRepo.delete.mockResolvedValue(mockLanguage)

      const result = await service.delete('vi')

      expect(result).toEqual({ message: 'Language deleted successfully' })
      expect(languageRepo.delete.mock.calls[0]).toEqual(['vi', true])
    })

    it('should throw NotFoundException when language to delete does not exist (P2025)', async () => {
      languageRepo.delete.mockRejectedValue(createPrismaKnownError('P2025'))

      await expect(service.delete('fr')).rejects.toThrow(NotFoundException)
    })

    it('should rethrow unknown errors', async () => {
      languageRepo.delete.mockRejectedValue(new Error('Unexpected failure'))

      await expect(service.delete('vi')).rejects.toThrow('Unexpected failure')
    })
  })
})
