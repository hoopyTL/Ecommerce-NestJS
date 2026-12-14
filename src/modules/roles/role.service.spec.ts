import { Test } from '@nestjs/testing'
import { Prisma } from '@prisma/client'
import { HTTPMethod } from 'src/shared/constants/http-method.constant'
import { RoleName } from 'src/shared/constants/role.constant'
import { RolePermissionsType, RoleType } from 'src/shared/models/shared-role.model'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'
import { RoleRepo } from './role.repo'
import { RoleService } from './role.service'

describe('RoleService', () => {
  let service: RoleService
  let repo: jest.Mocked<RoleRepo>
  let rbacCacheService: { invalidateRole: jest.Mock }

  const role: RoleType = {
    id: 21,
    name: 'STAFF',
    description: 'Staff role',
    isActive: true,
    createdById: 1,
    updatedById: 1,
    deletedById: null,
    deletedAt: null,
    createdAt: new Date('2026-11-25T00:00:00Z'),
    updatedAt: new Date('2026-11-25T00:00:00Z'),
  }
  const permission = {
    id: 11,
    name: 'List products',
    path: '/api/v1/products',
    method: HTTPMethod.GET,
    module: 'PRODUCT',
    description: '',
    createdById: 1,
    updatedById: 1,
    deletedById: null,
    deletedAt: null,
    createdAt: new Date('2026-11-25T00:00:00Z'),
    updatedAt: new Date('2026-11-25T00:00:00Z'),
  }
  const detail: RolePermissionsType = { ...role, permissions: [permission] }
  const updateData = { name: 'STAFF', permissionIds: [11] }
  const prismaError = (code: string) =>
    new Prisma.PrismaClientKnownRequestError('Database operation failed', { code, clientVersion: '6.19.3' })

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        RoleService,
        {
          provide: RoleRepo,
          useValue: {
            list: jest.fn(),
            findById: jest.fn().mockResolvedValue(detail),
            findPermissionsByIds: jest.fn().mockResolvedValue([{ id: 11 }]),
            create: jest.fn(),
            update: jest.fn(),
            delete: jest.fn(),
          },
        },
        {
          provide: RbacCacheService,
          useValue: {
            invalidateRole: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
    }).compile()
    service = module.get(RoleService)
    repo = module.get(RoleRepo)
    rbacCacheService = module.get(RbacCacheService)
  })

  it('returns paginated roles using the requested page and limit', async () => {
    const page = { data: [role], totalItems: 11, page: 2, limit: 10, totalPages: 2 }
    repo.list.mockResolvedValue(page)

    await expect(service.list({ page: 2, limit: 10 })).resolves.toEqual(page)
    expect(repo.list.mock.calls).toEqual([[{ page: 2, limit: 10 }]])
  })

  it('returns role detail including the active permissions provided by the repository', async () => {
    await expect(service.findById(21)).resolves.toEqual(detail)
    expect(repo.findById.mock.calls).toEqual([[21]])
  })

  it('returns the domain 404 error when role detail is missing', async () => {
    repo.findById.mockResolvedValue(null)

    await expect(service.findById(21)).rejects.toMatchObject({
      status: 404,
      response: { message: 'Error.NotFoundRecord' },
    })
  })

  it('creates a role with the authenticated actor and optional metadata', async () => {
    const data = { name: 'STAFF', description: 'Staff role', isActive: false }
    const created = { ...role, isActive: false, permissions: [] }
    repo.create.mockResolvedValue(created)

    await expect(service.create({ data, createdById: 1 })).resolves.toEqual(created)
    expect(repo.create.mock.calls).toEqual([[{ data, createdById: 1 }]])
  })

  it('maps duplicate role creation to the domain 422 error', async () => {
    repo.create.mockRejectedValue(prismaError('P2002'))

    await expect(service.create({ data: { name: 'STAFF' }, createdById: 1 })).rejects.toMatchObject({
      status: 422,
      response: { message: [{ message: 'Error.RoleAlreadyExists', path: 'name' }] },
    })
  })

  it('assigns validated permissions and updates the role using the authenticated actor', async () => {
    const data = { name: 'SUPPORT', description: 'Support role', isActive: false, permissionIds: [11] }
    const updated = { ...detail, name: 'SUPPORT', description: 'Support role', isActive: false, updatedById: 2 }
    repo.update.mockResolvedValue(updated)

    await expect(service.update({ id: 21, data, updatedById: 2 })).resolves.toEqual(updated)
    expect(repo.findPermissionsByIds.mock.calls).toEqual([[[11]]])
    expect(repo.update.mock.calls).toEqual([[{ id: 21, data, updatedById: 2 }]])
    expect(rbacCacheService.invalidateRole).toHaveBeenCalledWith(21)
  })

  it('deduplicates permission IDs before checking and assigning the permission set', async () => {
    repo.findPermissionsByIds.mockResolvedValue([{ id: 11 }, { id: 12 }])
    const updated = { ...detail, permissions: [permission, { ...permission, id: 12, method: HTTPMethod.POST }] }
    repo.update.mockResolvedValue(updated)

    await expect(
      service.update({ id: 21, data: { name: 'STAFF', permissionIds: [11, 12, 11] }, updatedById: 2 }),
    ).resolves.toEqual(updated)
    expect(repo.findPermissionsByIds.mock.calls).toEqual([[[11, 12]]])
    expect(repo.update.mock.calls).toEqual([
      [
        {
          id: 21,
          data: { name: 'STAFF', permissionIds: [11, 12] },
          updatedById: 2,
        },
      ],
    ])
  })

  it('clears permissions with an empty array without querying permission IDs', async () => {
    const updated = { ...detail, permissions: [] }
    repo.update.mockResolvedValue(updated)

    await expect(
      service.update({ id: 21, data: { name: 'STAFF', permissionIds: [] }, updatedById: 2 }),
    ).resolves.toEqual(updated)
    expect(repo.findPermissionsByIds.mock.calls).toHaveLength(0)
    expect(repo.update.mock.calls).toEqual([
      [
        {
          id: 21,
          data: { name: 'STAFF', permissionIds: [] },
          updatedById: 2,
        },
      ],
    ])
  })

  it('rejects permission IDs absent from active permissions before any write', async () => {
    repo.findPermissionsByIds.mockResolvedValue([{ id: 11 }])

    await expect(
      service.update({ id: 21, data: { name: 'SUPPORT', permissionIds: [11, 12] }, updatedById: 2 }),
    ).rejects.toMatchObject({
      status: 422,
      response: { message: [{ message: 'Error.InvalidPermissionIds', path: 'permissionIds' }] },
    })
    expect(repo.update.mock.calls).toHaveLength(0)
  })

  it.each([
    [RoleName.Admin, RoleName.Admin],
    [RoleName.Admin, 'SUPPORT'],
    [RoleName.Client, 'CUSTOMER'],
    [RoleName.Seller, 'MERCHANT'],
  ])('blocks updating base role %s to %s before any permission lookup or write', async (name, newName) => {
    repo.findById.mockResolvedValue({ ...detail, name })

    await expect(
      service.update({ id: 21, data: { name: newName, permissionIds: [] }, updatedById: 2 }),
    ).rejects.toMatchObject({ status: 403, response: { message: 'Error.ProhibitedActionOnBaseRole' } })
    expect(repo.findPermissionsByIds.mock.calls).toHaveLength(0)
    expect(repo.update.mock.calls).toHaveLength(0)
  })

  it.each([RoleName.Client, RoleName.Seller])(
    'allows permission updates for %s while preserving its name',
    async (name) => {
      repo.findById.mockResolvedValue({ ...detail, name })
      const updated = { ...detail, name, updatedById: 2 }
      repo.update.mockResolvedValue(updated)

      await expect(service.update({ id: 21, data: { name, permissionIds: [11] }, updatedById: 2 })).resolves.toEqual(
        updated,
      )
      expect(repo.update.mock.calls).toEqual([[{ id: 21, data: { name, permissionIds: [11] }, updatedById: 2 }]])
    },
  )

  it('returns 404 for a missing role before validating permissions or writing', async () => {
    repo.findById.mockResolvedValue(null)

    await expect(service.update({ id: 21, data: updateData, updatedById: 2 })).rejects.toMatchObject({
      status: 404,
      response: { message: 'Error.NotFoundRecord' },
    })
    expect(repo.findPermissionsByIds.mock.calls).toHaveLength(0)
    expect(repo.update.mock.calls).toHaveLength(0)
  })

  it('maps duplicate role names during update to the domain 422 error', async () => {
    repo.update.mockRejectedValue(prismaError('P2002'))

    await expect(service.update({ id: 21, data: updateData, updatedById: 2 })).rejects.toMatchObject({
      status: 422,
      response: { message: [{ message: 'Error.RoleAlreadyExists', path: 'name' }] },
    })
  })

  it('maps a role disappearing during update to the domain 404 error', async () => {
    repo.update.mockRejectedValue(prismaError('P2025'))

    await expect(service.update({ id: 21, data: updateData, updatedById: 2 })).rejects.toMatchObject({
      status: 404,
      response: { message: 'Error.NotFoundRecord' },
    })
  })

  it('soft deletes a custom role with the authenticated actor and returns a success message', async () => {
    repo.delete.mockResolvedValue({ ...role, deletedAt: new Date(), deletedById: 2 })

    await expect(service.delete({ id: 21, deletedById: 2 })).resolves.toEqual({ message: 'Role deleted successfully' })
    expect(repo.delete.mock.calls).toEqual([[{ id: 21, deletedById: 2 }, false]])
    expect(rbacCacheService.invalidateRole).toHaveBeenCalledWith(21)
  })

  it.each([RoleName.Admin, RoleName.Client, RoleName.Seller])(
    'blocks deleting base role %s before any write',
    async (name) => {
      repo.findById.mockResolvedValue({ ...detail, name })

      await expect(service.delete({ id: 21, deletedById: 2 })).rejects.toMatchObject({
        status: 403,
        response: { message: 'Error.ProhibitedActionOnBaseRole' },
      })
      expect(repo.delete.mock.calls).toHaveLength(0)
    },
  )

  it('returns 404 when deleting a missing role without calling the write operation', async () => {
    repo.findById.mockResolvedValue(null)

    await expect(service.delete({ id: 21, deletedById: 2 })).rejects.toMatchObject({
      status: 404,
      response: { message: 'Error.NotFoundRecord' },
    })
    expect(repo.delete.mock.calls).toHaveLength(0)
  })

  it('maps a role disappearing during delete to the domain 404 error', async () => {
    repo.delete.mockRejectedValue(prismaError('P2025'))

    await expect(service.delete({ id: 21, deletedById: 2 })).rejects.toMatchObject({
      status: 404,
      response: { message: 'Error.NotFoundRecord' },
    })
  })

  it.each(['list', 'findById'] as const)('preserves unexpected repository errors during %s', async (operation) => {
    const error = new Error('Connection interrupted')
    repo[operation].mockRejectedValue(error)
    const result = operation === 'list' ? service.list({ page: 1, limit: 10 }) : service.findById(21)

    await expect(result).rejects.toBe(error)
  })

  it.each(['create', 'update', 'delete'] as const)('preserves unexpected write errors during %s', async (operation) => {
    const error = new Error('Connection interrupted')
    repo[operation].mockRejectedValue(error)
    const operations = {
      create: () => service.create({ data: { name: 'STAFF' }, createdById: 1 }),
      update: () => service.update({ id: 21, data: updateData, updatedById: 2 }),
      delete: () => service.delete({ id: 21, deletedById: 2 }),
    }

    await expect(operations[operation]()).rejects.toBe(error)
  })

  it('preserves permission lookup failures without performing a role update', async () => {
    const error = new Error('Permission lookup interrupted')
    repo.findPermissionsByIds.mockRejectedValue(error)

    await expect(service.update({ id: 21, data: updateData, updatedById: 2 })).rejects.toBe(error)
    expect(repo.update.mock.calls).toHaveLength(0)
  })

  it.each(['update', 'delete'] as const)(
    'preserves role lookup failures during %s without writing',
    async (operation) => {
      const error = new Error('Role lookup interrupted')
      repo.findById.mockRejectedValue(error)
      const result =
        operation === 'update'
          ? service.update({ id: 21, data: updateData, updatedById: 2 })
          : service.delete({ id: 21, deletedById: 2 })

      await expect(result).rejects.toBe(error)
      expect(repo.update.mock.calls).toHaveLength(0)
      expect(repo.delete.mock.calls).toHaveLength(0)
      expect(rbacCacheService.invalidateRole).not.toHaveBeenCalled()
    },
  )
})
