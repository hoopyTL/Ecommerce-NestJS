import { UserStatus } from 'src/shared/constants/auth.constant'
import { HTTPMethod } from 'src/shared/constants/http-method.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'
import { SharedUserRepository } from './shared-user.repo'

describe('SharedUserRepository.canAccessRoute (2-tier RBAC cache)', () => {
  let userFindFirstMock: jest.Mock
  let roleFindFirstMock: jest.Mock
  let prismaMock: PrismaService
  let cacheMock: {
    getUser: jest.Mock
    setUser: jest.Mock
    getRole: jest.Mock
    setRole: jest.Mock
  }

  beforeEach(() => {
    userFindFirstMock = jest.fn()
    roleFindFirstMock = jest.fn()
    prismaMock = {
      user: {
        findFirst: userFindFirstMock,
      },
      role: {
        findFirst: roleFindFirstMock,
      },
    } as unknown as PrismaService

    cacheMock = {
      getUser: jest.fn(),
      setUser: jest.fn().mockResolvedValue(undefined),
      getRole: jest.fn(),
      setRole: jest.fn().mockResolvedValue(undefined),
    }
  })

  it('serves allowed and denied routes purely from 2-tier cache without touching PostgreSQL', async () => {
    cacheMock.getUser.mockResolvedValue({ isActive: true, roleId: 5 })
    cacheMock.getRole.mockResolvedValue({
      isActive: true,
      routes: ['GET:/api/v1/roles', 'POST:/api/v1/orders'],
    })

    const repo = new SharedUserRepository(prismaMock, cacheMock as unknown as RbacCacheService)

    await expect(repo.canAccessRoute(10, '/api/v1/roles', HTTPMethod.GET)).resolves.toBe(true)
    await expect(repo.canAccessRoute(10, '/api/v1/roles', HTTPMethod.DELETE)).resolves.toBe(false)

    expect(userFindFirstMock).not.toHaveBeenCalled()
    expect(roleFindFirstMock).not.toHaveBeenCalled()
    expect(cacheMock.setUser).not.toHaveBeenCalled()
    expect(cacheMock.setRole).not.toHaveBeenCalled()
  })

  it('populates both cache tiers on cold miss using live DB user and role permissions', async () => {
    cacheMock.getUser.mockResolvedValue(null)
    cacheMock.getRole.mockResolvedValue(null)
    userFindFirstMock.mockResolvedValue({ status: UserStatus.ACTIVE, roleId: 7 })
    roleFindFirstMock.mockResolvedValue({
      isActive: true,
      permissions: [
        { method: HTTPMethod.GET, path: '/api/v1/users' },
        { method: HTTPMethod.POST, path: '/api/v1/users' },
      ],
    })

    const repo = new SharedUserRepository(prismaMock, cacheMock as unknown as RbacCacheService)

    await expect(repo.canAccessRoute(42, '/api/v1/users', HTTPMethod.POST)).resolves.toBe(true)

    expect(userFindFirstMock).toHaveBeenCalledWith({
      where: { id: 42, deletedAt: null },
      select: { status: true, roleId: true },
    })
    expect(cacheMock.setUser).toHaveBeenCalledWith(42, { isActive: true, roleId: 7 })
    expect(roleFindFirstMock).toHaveBeenCalledWith({
      where: { id: 7, deletedAt: null },
      select: {
        isActive: true,
        permissions: {
          where: { deletedAt: null },
          select: { method: true, path: true },
        },
      },
    })
    expect(cacheMock.setRole).toHaveBeenCalledWith(7, {
      isActive: true,
      routes: ['GET:/api/v1/users', 'POST:/api/v1/users'],
    })
  })

  it('negative-caches blocked or deleted users and short-circuits before Tier 2 lookup', async () => {
    cacheMock.getUser.mockResolvedValue(null)
    userFindFirstMock.mockResolvedValueOnce({ status: UserStatus.BLOCKED, roleId: 3 }).mockResolvedValueOnce(null)

    const repo = new SharedUserRepository(prismaMock, cacheMock as unknown as RbacCacheService)

    await expect(repo.canAccessRoute(11, '/api/v1/roles', HTTPMethod.GET)).resolves.toBe(false)
    expect(cacheMock.setUser).toHaveBeenCalledWith(11, { isActive: false, roleId: 3 })

    await expect(repo.canAccessRoute(12, '/api/v1/roles', HTTPMethod.GET)).resolves.toBe(false)
    expect(cacheMock.setUser).toHaveBeenCalledWith(12, { isActive: false, roleId: null })

    expect(cacheMock.getRole).not.toHaveBeenCalled()
    expect(roleFindFirstMock).not.toHaveBeenCalled()
  })

  it('negative-caches inactive or soft-deleted roles and denies access', async () => {
    cacheMock.getUser.mockResolvedValue({ isActive: true, roleId: 8 })
    cacheMock.getRole.mockResolvedValue(null)
    roleFindFirstMock.mockResolvedValueOnce({
      isActive: false,
      permissions: [{ method: HTTPMethod.GET, path: '/api/v1/roles' }],
    })

    const repo = new SharedUserRepository(prismaMock, cacheMock as unknown as RbacCacheService)

    await expect(repo.canAccessRoute(15, '/api/v1/roles', HTTPMethod.GET)).resolves.toBe(false)
    expect(cacheMock.setRole).toHaveBeenCalledWith(8, { isActive: false, routes: [] })
  })

  it('falls back cleanly to PostgreSQL when RbacCacheService is unavailable or omitted', async () => {
    userFindFirstMock.mockResolvedValue({ status: UserStatus.ACTIVE, roleId: 4 })
    roleFindFirstMock.mockResolvedValue({
      isActive: true,
      permissions: [{ method: HTTPMethod.GET, path: '/api/v1/orders' }],
    })

    const repoWithoutCache = new SharedUserRepository(prismaMock)
    await expect(repoWithoutCache.canAccessRoute(20, '/api/v1/orders', HTTPMethod.GET)).resolves.toBe(true)
    await expect(repoWithoutCache.canAccessRoute(20, '/api/v1/roles', HTTPMethod.GET)).resolves.toBe(false)
  })
})
