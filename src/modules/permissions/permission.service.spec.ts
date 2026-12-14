import { Test } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { HTTPMethod } from 'src/shared/constants/http-method.constant'
import { PermissionType } from 'src/shared/models/shared-permission.model'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'
import { PermissionRepo } from './permission.repo'
import { PermissionService } from './permission.service'

describe('PermissionService', () => {
  let service: PermissionService
  let repo: jest.Mocked<PermissionRepo>
  let rbacCacheService: { invalidateRoles: jest.Mock }

  const permission: PermissionType = {
    id: 11,
    name: 'List products',
    path: '/api/v1/products',
    method: HTTPMethod.GET,
    module: 'PRODUCT',
    description: 'Read product listings',
    createdById: 1,
    updatedById: 1,
    deletedById: null,
    deletedAt: null,
    createdAt: new Date('2026-11-25T00:00:00Z'),
    updatedAt: new Date('2026-11-25T00:00:00Z'),
  }
  const body = { name: 'List products', path: '/api/v1/products', method: HTTPMethod.GET }
  const prismaError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError('Database operation failed', { code, clientVersion: '6.19.3' })

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        PermissionService,
        {
          provide: PermissionRepo,
          useValue: {
            list: jest.fn(),
            findById: jest.fn(),
            create: jest.fn(),
            update: jest.fn(),
            delete: jest.fn(),
          },
        },
        {
          provide: RbacCacheService,
          useValue: {
            invalidateRoles: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile()
    service = module.get(PermissionService)
    repo = module.get(PermissionRepo)
    rbacCacheService = module.get(RbacCacheService)
  })

  it('returns paginated permissions and forwards the requested page and limit', async () => {
    const page = { data: [permission], totalItems: 11, page: 2, limit: 10, totalPages: 2 }
    repo.list.mockResolvedValue(page)

    await expect(service.list({ page: 2, limit: 10 })).resolves.toEqual(page)
    expect(repo.list.mock.calls).toEqual([[{ page: 2, limit: 10 }]])
  })

  it('returns permission detail when the active record exists', async () => {
    repo.findById.mockResolvedValue(permission)

    await expect(service.findById(11)).resolves.toEqual(permission)
    expect(repo.findById.mock.calls).toEqual([[11]])
  })

  it('returns the domain 404 error when permission detail is missing', async () => {
    repo.findById.mockResolvedValue(null)

    await expect(service.findById(11)).rejects.toMatchObject({
      status: 404,
      response: { message: 'Error.NotFoundRecord' },
    })
  })

  it('creates a permission with the authenticated actor rather than client audit data', async () => {
    repo.create.mockResolvedValue(permission)

    await expect(service.create({ data: body, createdById: 1 })).resolves.toEqual(permission)
    expect(repo.create.mock.calls).toEqual([[{ data: body, createdById: 1 }]])
  })

  it('updates the selected permission with the authenticated actor and invalidates linked roles', async () => {
    const data = { ...body, name: 'Read products' }
    const updated = { ...permission, name: 'Read products', updatedById: 2 }
    repo.update.mockResolvedValue({ ...updated, roles: [{ id: 1 }, { id: 3 }] })

    await expect(service.update({ id: 11, data, updatedById: 2 })).resolves.toEqual(updated)
    expect(repo.update.mock.calls).toEqual([[{ id: 11, data, updatedById: 2 }]])
    expect(rbacCacheService.invalidateRoles).toHaveBeenCalledWith([1, 3])
  })

  it('soft deletes with the authenticated actor, invalidates linked roles, and returns a success message', async () => {
    repo.delete.mockResolvedValue({
      ...permission,
      deletedAt: new Date(),
      deletedById: 2,
      roles: [{ id: 1 }, { id: 4 }],
    })

    await expect(service.delete({ id: 11, deletedById: 2 })).resolves.toEqual({
      message: 'Permission deleted successfully',
    })
    expect(repo.delete.mock.calls).toEqual([[{ id: 11, deletedById: 2 }, false]])
    expect(rbacCacheService.invalidateRoles).toHaveBeenCalledWith([1, 4])
  })

  it.each(['create', 'update'] as const)(
    'maps duplicate active routes during %s to the domain 422 error',
    async (operation) => {
      repo[operation].mockRejectedValue(prismaError('P2002'))
      const result =
        operation === 'create'
          ? service.create({ data: body, createdById: 1 })
          : service.update({ id: 11, data: body, updatedById: 2 })

      await expect(result).rejects.toMatchObject({
        status: 422,
        response: { message: [{ message: 'Error.PermissionAlreadyExists', path: 'path' }] },
      })
    },
  )

  it.each(['update', 'delete'] as const)(
    'maps missing records during %s to the domain 404 error',
    async (operation) => {
      repo[operation].mockRejectedValue(prismaError('P2025'))
      const result =
        operation === 'update'
          ? service.update({ id: 11, data: body, updatedById: 2 })
          : service.delete({ id: 11, deletedById: 2 })

      await expect(result).rejects.toMatchObject({ status: 404, response: { message: 'Error.NotFoundRecord' } })
    },
  )

  it.each(['list', 'findById'] as const)('preserves unexpected repository errors during %s', async (operation) => {
    const error = new Error('Connection interrupted')
    repo[operation].mockRejectedValue(error)
    const result = operation === 'list' ? service.list({ page: 1, limit: 10 }) : service.findById(11)

    await expect(result).rejects.toBe(error)
  })

  it.each(['create', 'update', 'delete'] as const)('preserves unexpected write errors during %s', async (operation) => {
    const error = new Error('Connection interrupted')
    repo[operation].mockRejectedValue(error)
    const operations = {
      create: () => service.create({ data: body, createdById: 1 }),
      update: () => service.update({ id: 11, data: body, updatedById: 2 }),
      delete: () => service.delete({ id: 11, deletedById: 2 }),
    }

    await expect(operations[operation]()).rejects.toBe(error)
    expect(rbacCacheService.invalidateRoles).not.toHaveBeenCalled()
  })
})
