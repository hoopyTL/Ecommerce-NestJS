import { Test, TestingModule } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { ForbiddenAccessException, NotFoundRecordException } from 'src/shared/error'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { PrismaService } from 'src/shared/services/prisma.service'
import { ProductTranslationAlreadyExistsException } from './product-translation.error'
import { CreateProductTranslationBodySchema, GetProductTranslationParamsSchema } from './product-translation.model'
import { ProductTranslationRepo } from './product-translation.repo'
import { ProductTranslationService } from './product-translation.service'

describe('ProductTranslationModule', () => {
  const ADMIN_ROLE_ID = 1
  const SELLER_ROLE_ID = 3
  const ADMIN_USER_ID = 1
  const SELLER_A_ID = 10
  const SELLER_B_ID = 20

  const now = new Date('2026-12-07T00:00:00.000Z')
  const sampleTranslation = {
    id: 50,
    productId: 101,
    languageId: 'vi',
    name: 'Ao Polo Co Dien',
    description: 'Chat lieu cotton 100%',
    createdById: SELLER_A_ID,
    updatedById: SELLER_A_ID,
    deletedById: null,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  }

  const createPrismaKnownError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError('Prisma error', {
      code,
      clientVersion: '6.0.0',
    })

  describe('Contract schemas', () => {
    it('accepts valid body and trims name/languageId while rejecting unknown fields and invalid values', () => {
      const parsed = CreateProductTranslationBodySchema.parse({
        productId: 101,
        languageId: ' vi ',
        name: '  Ao Polo  ',
        description: 'Mo ta chi tiet',
      })

      expect(parsed).toEqual({
        productId: 101,
        languageId: 'vi',
        name: 'Ao Polo',
        description: 'Mo ta chi tiet',
      })

      expect(
        CreateProductTranslationBodySchema.safeParse({
          productId: 101,
          languageId: 'vi',
          name: 'Ao Polo',
          description: 'Mo ta',
          extraField: 'hack',
        }).success,
      ).toBe(false)

      expect(
        CreateProductTranslationBodySchema.safeParse({
          productId: 0,
          languageId: 'vi',
          name: 'Ao Polo',
          description: '',
        }).success,
      ).toBe(false)

      expect(
        CreateProductTranslationBodySchema.safeParse({
          productId: 101,
          languageId: 'too-long-lang',
          name: 'Ao Polo',
          description: '',
        }).success,
      ).toBe(false)

      expect(GetProductTranslationParamsSchema.parse({ productTranslationId: '50' })).toEqual({
        productTranslationId: 50,
      })
      expect(GetProductTranslationParamsSchema.safeParse({ productTranslationId: '0' }).success).toBe(false)
    })
  })

  describe('ProductTranslationRepo', () => {
    it('findByIdWithOwner filters deletedAt: null and active parent product and includes product.createdById', async () => {
      const row = { ...sampleTranslation, product: { createdById: SELLER_A_ID } }
      const findFirst = jest.fn().mockResolvedValue(row)
      const findUnique = jest.fn().mockResolvedValue(row)
      const prismaMock = {
        productTranslation: { findFirst, findUnique },
      } as unknown as PrismaService

      const repo = new ProductTranslationRepo(prismaMock)
      const result = await repo.findByIdWithOwner(50)

      expect(result).toEqual(row)
      const activeCall = (findFirst.mock.calls[0] ?? findUnique.mock.calls[0]) as [Record<string, unknown>] | undefined
      expect(activeCall?.[0]).toEqual({
        where: {
          id: 50,
          deletedAt: null,
          product: { deletedAt: null },
        },
        include: {
          product: {
            select: { createdById: true },
          },
        },
      })
    })

    it('findActiveProductOwnerById filters deletedAt: null and selects only id and createdById', async () => {
      const findFirst = jest.fn().mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      const findUnique = jest.fn().mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
      const prismaMock = {
        product: { findFirst, findUnique },
      } as unknown as PrismaService

      const repo = new ProductTranslationRepo(prismaMock)
      const result = await repo.findActiveProductOwnerById(101)

      expect(result).toEqual({ id: 101, createdById: SELLER_A_ID })
      const activeCall = (findFirst.mock.calls[0] ?? findUnique.mock.calls[0]) as [Record<string, unknown>] | undefined
      expect(activeCall?.[0]).toEqual({
        where: { id: 101, deletedAt: null },
        select: { id: true, createdById: true },
      })
    })

    it('findActiveLanguageById filters deletedAt: null and selects only id', async () => {
      const findFirst = jest.fn().mockResolvedValue({ id: 'vi' })
      const findUnique = jest.fn().mockResolvedValue({ id: 'vi' })
      const prismaMock = {
        language: { findFirst, findUnique },
      } as unknown as PrismaService

      const repo = new ProductTranslationRepo(prismaMock)
      const result = await repo.findActiveLanguageById('vi')

      expect(result).toEqual({ id: 'vi' })
      const activeCall = (findFirst.mock.calls[0] ?? findUnique.mock.calls[0]) as [Record<string, unknown>] | undefined
      expect(activeCall?.[0]).toEqual({
        where: { id: 'vi', deletedAt: null },
        select: { id: true },
      })
    })

    it('create writes product translation with createdById and updatedById', async () => {
      const create = jest.fn().mockResolvedValue(sampleTranslation)
      const prismaMock = {
        productTranslation: { create },
      } as unknown as PrismaService

      const repo = new ProductTranslationRepo(prismaMock)
      const data = {
        productId: 101,
        languageId: 'vi',
        name: 'Ao Polo Co Dien',
        description: 'Chat lieu cotton 100%',
      }
      const result = await repo.create({ createdById: SELLER_A_ID, data })

      expect(result).toEqual(sampleTranslation)
      expect(create).toHaveBeenCalledWith({
        data: {
          ...data,
          createdById: SELLER_A_ID,
          updatedById: SELLER_A_ID,
        },
      })
    })

    it('update enforces deletedAt: null on both translation and parent product', async () => {
      const update = jest.fn().mockResolvedValue(sampleTranslation)
      const prismaMock = {
        productTranslation: { update },
      } as unknown as PrismaService

      const repo = new ProductTranslationRepo(prismaMock)
      const data = {
        productId: 101,
        languageId: 'vi',
        name: 'Ao Polo Moi',
        description: 'Mo ta moi',
      }
      const result = await repo.update({ id: 50, updatedById: ADMIN_USER_ID, data })

      expect(result).toEqual(sampleTranslation)
      expect(update).toHaveBeenCalledWith({
        where: {
          id: 50,
          deletedAt: null,
          product: { deletedAt: null },
        },
        data: {
          ...data,
          updatedById: ADMIN_USER_ID,
        },
      })
    })

    it('delete soft-deletes active translation of active product and supports isHard delete', async () => {
      const update = jest.fn().mockResolvedValue(sampleTranslation)
      const hardDelete = jest.fn().mockResolvedValue(sampleTranslation)
      const prismaMock = {
        productTranslation: { update, delete: hardDelete },
      } as unknown as PrismaService

      const repo = new ProductTranslationRepo(prismaMock)

      const softResult = await repo.delete({ id: 50, deletedById: SELLER_A_ID })
      expect(softResult).toEqual(sampleTranslation)
      const softArgs = (
        update.mock.calls[0] as [
          {
            where: { id: number; deletedAt: null; product: { deletedAt: null } }
            data: { deletedAt: Date; deletedById: number }
          },
        ]
      )[0]
      expect(softArgs.where).toEqual({
        id: 50,
        deletedAt: null,
        product: { deletedAt: null },
      })
      expect(softArgs.data.deletedAt).toBeInstanceOf(Date)
      expect(softArgs.data.deletedById).toBe(SELLER_A_ID)

      const hardResult = await repo.delete({ id: 50, deletedById: SELLER_A_ID }, true)
      expect(hardResult).toEqual(sampleTranslation)
      expect(hardDelete).toHaveBeenCalledWith({ where: { id: 50 } })
    })
  })

  describe('ProductTranslationService', () => {
    let service: ProductTranslationService
    let repo: {
      findByIdWithOwner: jest.Mock
      findActiveProductOwnerById: jest.Mock
      findActiveLanguageById: jest.Mock
      create: jest.Mock
      update: jest.Mock
      delete: jest.Mock
    }
    let sharedUserRepository: {
      findUnique: jest.Mock
    }
    let sharedRoleRepository: {
      getAdminRoleId: jest.Mock
    }

    beforeEach(async () => {
      repo = {
        findByIdWithOwner: jest.fn(),
        findActiveProductOwnerById: jest.fn(),
        findActiveLanguageById: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      }
      sharedUserRepository = {
        findUnique: jest.fn(),
      }
      sharedRoleRepository = {
        getAdminRoleId: jest.fn().mockResolvedValue(ADMIN_ROLE_ID),
      }

      const module: TestingModule = await Test.createTestingModule({
        providers: [
          ProductTranslationService,
          { provide: ProductTranslationRepo, useValue: repo },
          { provide: SharedUserRepository, useValue: sharedUserRepository },
          { provide: SharedRoleRepository, useValue: sharedRoleRepository },
        ],
      }).compile()

      service = module.get<ProductTranslationService>(ProductTranslationService)
    })

    describe('findById', () => {
      it('throws 404 NotFoundRecordException when translation is missing or parent product is soft-deleted', async () => {
        repo.findByIdWithOwner.mockResolvedValue(null)

        await expect(service.findById({ id: 999, actorUserId: SELLER_A_ID })).rejects.toBe(NotFoundRecordException)
        expect(sharedUserRepository.findUnique).not.toHaveBeenCalled()
      })

      it('returns translation without owner relation wrapper for owner with 0 live DB admin queries', async () => {
        repo.findByIdWithOwner.mockResolvedValue({
          ...sampleTranslation,
          product: { createdById: SELLER_A_ID },
        })

        const result = await service.findById({ id: 50, actorUserId: SELLER_A_ID })

        expect(result).toEqual(sampleTranslation)
        expect(sharedUserRepository.findUnique).not.toHaveBeenCalled()
      })

      it('allows live Admin to read another shop product translation', async () => {
        repo.findByIdWithOwner.mockResolvedValue({
          ...sampleTranslation,
          product: { createdById: SELLER_B_ID },
        })
        sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })

        const result = await service.findById({ id: 50, actorUserId: ADMIN_USER_ID })

        expect(result).toEqual(sampleTranslation)
        expect(sharedUserRepository.findUnique).toHaveBeenCalledWith({ id: ADMIN_USER_ID })
      })

      it('throws 403 ForbiddenAccessException when non-Admin Seller reads another shop translation', async () => {
        repo.findByIdWithOwner.mockResolvedValue({
          ...sampleTranslation,
          product: { createdById: SELLER_B_ID },
        })
        sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })

        await expect(service.findById({ id: 50, actorUserId: SELLER_A_ID })).rejects.toBe(ForbiddenAccessException)
      })
    })

    describe('create', () => {
      const createData = {
        productId: 101,
        languageId: 'vi',
        name: 'Ao Polo Co Dien',
        description: 'Chat lieu cotton 100%',
      }

      it('creates translation for active product and language when actor owns product (0 admin queries)', async () => {
        repo.findActiveProductOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
        repo.findActiveLanguageById.mockResolvedValue({ id: 'vi' })
        repo.create.mockResolvedValue(sampleTranslation)

        const result = await service.create({ data: createData, createdById: SELLER_A_ID })

        expect(result).toEqual(sampleTranslation)
        expect(sharedUserRepository.findUnique).not.toHaveBeenCalled()
        expect(repo.create).toHaveBeenCalledWith({ data: createData, createdById: SELLER_A_ID })
      })

      it('allows live Admin to create translation for another shop product', async () => {
        repo.findActiveProductOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_B_ID })
        repo.findActiveLanguageById.mockResolvedValue({ id: 'vi' })
        sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
        repo.create.mockResolvedValue(sampleTranslation)

        const result = await service.create({ data: createData, createdById: ADMIN_USER_ID })

        expect(result).toEqual(sampleTranslation)
        expect(sharedUserRepository.findUnique).toHaveBeenCalledWith({ id: ADMIN_USER_ID })
      })

      it('throws 404 NotFoundRecordException when product or language is missing or soft-deleted', async () => {
        repo.findActiveProductOwnerById.mockResolvedValueOnce(null)
        repo.findActiveLanguageById.mockResolvedValueOnce({ id: 'vi' })

        await expect(service.create({ data: createData, createdById: SELLER_A_ID })).rejects.toBe(
          NotFoundRecordException,
        )
        expect(repo.create).not.toHaveBeenCalled()

        repo.findActiveProductOwnerById.mockResolvedValueOnce({ id: 101, createdById: SELLER_A_ID })
        repo.findActiveLanguageById.mockResolvedValueOnce(null)

        await expect(service.create({ data: createData, createdById: SELLER_A_ID })).rejects.toBe(
          NotFoundRecordException,
        )
        expect(repo.create).not.toHaveBeenCalled()
      })

      it('throws 403 ForbiddenAccessException when non-Admin Seller creates translation for another shop product', async () => {
        repo.findActiveProductOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_B_ID })
        repo.findActiveLanguageById.mockResolvedValue({ id: 'vi' })
        sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })

        await expect(service.create({ data: createData, createdById: SELLER_A_ID })).rejects.toBe(
          ForbiddenAccessException,
        )
        expect(repo.create).not.toHaveBeenCalled()
      })

      it('maps P2002 to 422, P2003 to 404, and rethrows unexpected errors', async () => {
        const unexpectedError = new Error('DB timeout')
        repo.findActiveProductOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
        repo.findActiveLanguageById.mockResolvedValue({ id: 'vi' })
        repo.create
          .mockRejectedValueOnce(createPrismaKnownError('P2002'))
          .mockRejectedValueOnce(createPrismaKnownError('P2003'))
          .mockRejectedValueOnce(unexpectedError)

        await expect(service.create({ data: createData, createdById: SELLER_A_ID })).rejects.toBe(
          ProductTranslationAlreadyExistsException,
        )
        await expect(service.create({ data: createData, createdById: SELLER_A_ID })).rejects.toBe(
          NotFoundRecordException,
        )
        await expect(service.create({ data: createData, createdById: SELLER_A_ID })).rejects.toBe(unexpectedError)
      })
    })

    describe('update', () => {
      const updateData = {
        productId: 101,
        languageId: 'vi',
        name: 'Ao Polo Updated',
        description: 'Mo ta cap nhat',
      }

      it('throws 404 NotFoundRecordException when translation is missing or parent product is soft-deleted', async () => {
        repo.findByIdWithOwner.mockResolvedValue(null)

        await expect(service.update({ id: 999, data: updateData, updatedById: SELLER_A_ID })).rejects.toBe(
          NotFoundRecordException,
        )
        expect(repo.findActiveProductOwnerById).not.toHaveBeenCalled()
        expect(repo.update).not.toHaveBeenCalled()
      })

      it('throws 403 ForbiddenAccessException when Seller updates another shop translation before checking target FKs', async () => {
        repo.findByIdWithOwner.mockResolvedValue({
          ...sampleTranslation,
          product: { createdById: SELLER_B_ID },
        })
        sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })

        await expect(service.update({ id: 50, data: updateData, updatedById: SELLER_A_ID })).rejects.toBe(
          ForbiddenAccessException,
        )
        expect(repo.findActiveProductOwnerById).not.toHaveBeenCalled()
        expect(repo.update).not.toHaveBeenCalled()
      })

      it('blocks cross-shop translation hijacking (403) when Seller moves own translation to another shop productId', async () => {
        repo.findByIdWithOwner.mockResolvedValue({
          ...sampleTranslation,
          productId: 101,
          product: { createdById: SELLER_A_ID },
        })
        repo.findActiveProductOwnerById.mockResolvedValue({ id: 202, createdById: SELLER_B_ID })
        repo.findActiveLanguageById.mockResolvedValue({ id: 'vi' })
        sharedUserRepository.findUnique.mockResolvedValue({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })

        await expect(
          service.update({
            id: 50,
            data: { ...updateData, productId: 202 },
            updatedById: SELLER_A_ID,
          }),
        ).rejects.toBe(ForbiddenAccessException)
        expect(repo.update).not.toHaveBeenCalled()
      })

      it('updates translation for owner with 0 live DB admin queries', async () => {
        const updated = { ...sampleTranslation, name: 'Ao Polo Updated' }
        repo.findByIdWithOwner.mockResolvedValue({
          ...sampleTranslation,
          product: { createdById: SELLER_A_ID },
        })
        repo.findActiveProductOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
        repo.findActiveLanguageById.mockResolvedValue({ id: 'vi' })
        repo.update.mockResolvedValue(updated)

        const result = await service.update({ id: 50, data: updateData, updatedById: SELLER_A_ID })

        expect(result).toEqual(updated)
        expect(sharedUserRepository.findUnique).not.toHaveBeenCalled()
        expect(repo.update).toHaveBeenCalledWith({ id: 50, data: updateData, updatedById: SELLER_A_ID })
      })

      it('allows live Admin to update translation across shops and throws 404 when target product/language is inactive', async () => {
        repo.findByIdWithOwner.mockResolvedValue({
          ...sampleTranslation,
          productId: 101,
          product: { createdById: SELLER_A_ID },
        })
        sharedUserRepository.findUnique.mockResolvedValue({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
        repo.findActiveProductOwnerById.mockResolvedValueOnce({ id: 202, createdById: SELLER_B_ID })
        repo.findActiveLanguageById.mockResolvedValueOnce({ id: 'en' })
        repo.update.mockResolvedValueOnce({ ...sampleTranslation, productId: 202, languageId: 'en' })

        const moved = await service.update({
          id: 50,
          data: { ...updateData, productId: 202, languageId: 'en' },
          updatedById: ADMIN_USER_ID,
        })
        expect(moved.productId).toBe(202)

        repo.findActiveProductOwnerById.mockResolvedValueOnce({ id: 202, createdById: SELLER_B_ID })
        repo.findActiveLanguageById.mockResolvedValueOnce(null)

        await expect(
          service.update({
            id: 50,
            data: { ...updateData, productId: 202, languageId: 'xx' },
            updatedById: ADMIN_USER_ID,
          }),
        ).rejects.toBe(NotFoundRecordException)
      })

      it('maps P2002 to 422, P2025/P2003 to 404, and rethrows unexpected errors', async () => {
        const unexpectedError = new Error('DB failure')
        repo.findByIdWithOwner.mockResolvedValue({
          ...sampleTranslation,
          product: { createdById: SELLER_A_ID },
        })
        repo.findActiveProductOwnerById.mockResolvedValue({ id: 101, createdById: SELLER_A_ID })
        repo.findActiveLanguageById.mockResolvedValue({ id: 'vi' })
        repo.update
          .mockRejectedValueOnce(createPrismaKnownError('P2002'))
          .mockRejectedValueOnce(createPrismaKnownError('P2025'))
          .mockRejectedValueOnce(createPrismaKnownError('P2003'))
          .mockRejectedValueOnce(unexpectedError)

        await expect(service.update({ id: 50, data: updateData, updatedById: SELLER_A_ID })).rejects.toBe(
          ProductTranslationAlreadyExistsException,
        )
        await expect(service.update({ id: 50, data: updateData, updatedById: SELLER_A_ID })).rejects.toBe(
          NotFoundRecordException,
        )
        await expect(service.update({ id: 50, data: updateData, updatedById: SELLER_A_ID })).rejects.toBe(
          NotFoundRecordException,
        )
        await expect(service.update({ id: 50, data: updateData, updatedById: SELLER_A_ID })).rejects.toBe(
          unexpectedError,
        )
      })
    })

    describe('delete', () => {
      it('throws 404 when translation is missing and 403 when non-Admin Seller deletes another shop translation', async () => {
        repo.findByIdWithOwner.mockResolvedValueOnce(null)
        await expect(service.delete({ id: 999, deletedById: SELLER_A_ID })).rejects.toBe(NotFoundRecordException)
        expect(repo.delete).not.toHaveBeenCalled()

        repo.findByIdWithOwner.mockResolvedValueOnce({
          ...sampleTranslation,
          product: { createdById: SELLER_B_ID },
        })
        sharedUserRepository.findUnique.mockResolvedValueOnce({ id: SELLER_A_ID, roleId: SELLER_ROLE_ID })
        await expect(service.delete({ id: 50, deletedById: SELLER_A_ID })).rejects.toBe(ForbiddenAccessException)
        expect(repo.delete).not.toHaveBeenCalled()
      })

      it('soft-deletes translation for owner (0 admin queries) and live Admin', async () => {
        repo.findByIdWithOwner.mockResolvedValueOnce({
          ...sampleTranslation,
          product: { createdById: SELLER_A_ID },
        })
        repo.delete.mockResolvedValueOnce(sampleTranslation)

        await expect(service.delete({ id: 50, deletedById: SELLER_A_ID })).resolves.toEqual({
          message: 'Delete successfully',
        })
        expect(sharedUserRepository.findUnique).not.toHaveBeenCalled()

        repo.findByIdWithOwner.mockResolvedValueOnce({
          ...sampleTranslation,
          product: { createdById: SELLER_B_ID },
        })
        sharedUserRepository.findUnique.mockResolvedValueOnce({ id: ADMIN_USER_ID, roleId: ADMIN_ROLE_ID })
        repo.delete.mockResolvedValueOnce(sampleTranslation)

        await expect(service.delete({ id: 50, deletedById: ADMIN_USER_ID })).resolves.toEqual({
          message: 'Delete successfully',
        })
        expect(sharedUserRepository.findUnique).toHaveBeenCalledWith({ id: ADMIN_USER_ID })
      })

      it('maps P2025 to 404 and rethrows unexpected errors', async () => {
        const unexpectedError = new Error('Connection reset')
        repo.findByIdWithOwner.mockResolvedValue({
          ...sampleTranslation,
          product: { createdById: SELLER_A_ID },
        })
        repo.delete.mockRejectedValueOnce(createPrismaKnownError('P2025')).mockRejectedValueOnce(unexpectedError)

        await expect(service.delete({ id: 50, deletedById: SELLER_A_ID })).rejects.toBe(NotFoundRecordException)
        await expect(service.delete({ id: 50, deletedById: SELLER_A_ID })).rejects.toBe(unexpectedError)
      })
    })
  })
})
