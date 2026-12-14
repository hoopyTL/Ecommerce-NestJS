import { DiscoveryService, MetadataScanner, NestFactory } from '@nestjs/core'
import { HTTPMethod } from 'src/shared/constants/http-method.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'
import {
  collectProtectedRoutes,
  PermissionSyncCliModule,
  syncPermissions,
  SyncPermissionRoute,
} from '../scripts/sync-permissions'

describe('sync-permissions script (PostgreSQL integration)', () => {
  const runId = `sync_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const testPrefix = `/__test-${runId}`
  const testAdminRoleName = `__TEST_ADMIN_${runId}`
  const testStaffRoleName = `__TEST_STAFF_${runId}`
  const missingAdminRoleName = `__TEST_MISSING_ADMIN_${runId}`

  let prismaService: PrismaService
  let adminRoleId: number
  let staffRoleId: number

  const baseRoutes: SyncPermissionRoute[] = [
    { method: HTTPMethod.GET, path: `${testPrefix}/items`, module: 'ITEMS' },
    { method: HTTPMethod.GET, path: `${testPrefix}/items/:itemId`, module: 'ITEMS' },
    { method: HTTPMethod.POST, path: `${testPrefix}/items`, module: 'ITEMS' },
  ]

  beforeAll(async () => {
    prismaService = new PrismaService()
    await prismaService.$connect()

    const [adminRole, staffRole] = await Promise.all([
      prismaService.role.create({
        data: { name: testAdminRoleName, description: 'Temporary admin role for sync tests', isActive: true },
      }),
      prismaService.role.create({
        data: { name: testStaffRoleName, description: 'Temporary staff role for sync tests', isActive: true },
      }),
    ])

    adminRoleId = adminRole.id
    staffRoleId = staffRole.id
  })

  afterAll(async () => {
    await prismaService.permission.deleteMany({
      where: { path: { startsWith: testPrefix } },
    })
    await prismaService.role.deleteMany({
      where: { id: { in: [adminRoleId, staffRoleId] } },
    })
    await prismaService.$disconnect()
  })

  it('collects the 55 protected routes from AppModule controllers with uppercase modules', async () => {
    const app = await NestFactory.createApplicationContext(PermissionSyncCliModule, {
      logger: false,
    })

    try {
      const discoveryService = app.get(DiscoveryService)
      const metadataScanner = app.get(MetadataScanner)
      const routes = collectProtectedRoutes(discoveryService, metadataScanner, 'api/v1')

      expect(routes).toHaveLength(55)
      expect(routes).toEqual(
        expect.arrayContaining([
          { method: HTTPMethod.POST, path: '/api/v1/brands', module: 'BRANDS' },
          { method: HTTPMethod.PUT, path: '/api/v1/brands/:brandId', module: 'BRANDS' },
          { method: HTTPMethod.DELETE, path: '/api/v1/brands/:brandId', module: 'BRANDS' },
          {
            method: HTTPMethod.GET,
            path: '/api/v1/brand-translations/:brandTranslationId',
            module: 'BRAND-TRANSLATIONS',
          },
          { method: HTTPMethod.POST, path: '/api/v1/brand-translations', module: 'BRAND-TRANSLATIONS' },
          {
            method: HTTPMethod.PUT,
            path: '/api/v1/brand-translations/:brandTranslationId',
            module: 'BRAND-TRANSLATIONS',
          },
          {
            method: HTTPMethod.DELETE,
            path: '/api/v1/brand-translations/:brandTranslationId',
            module: 'BRAND-TRANSLATIONS',
          },
          { method: HTTPMethod.GET, path: '/api/v1/cart', module: 'CART' },
          { method: HTTPMethod.POST, path: '/api/v1/cart', module: 'CART' },
          { method: HTTPMethod.PUT, path: '/api/v1/cart/:cartItemId', module: 'CART' },
          { method: HTTPMethod.POST, path: '/api/v1/cart/delete', module: 'CART' },
          { method: HTTPMethod.POST, path: '/api/v1/categories', module: 'CATEGORIES' },
          { method: HTTPMethod.PUT, path: '/api/v1/categories/:categoryId', module: 'CATEGORIES' },
          { method: HTTPMethod.DELETE, path: '/api/v1/categories/:categoryId', module: 'CATEGORIES' },
          {
            method: HTTPMethod.GET,
            path: '/api/v1/category-translations/:categoryTranslationId',
            module: 'CATEGORY-TRANSLATIONS',
          },
          { method: HTTPMethod.POST, path: '/api/v1/category-translations', module: 'CATEGORY-TRANSLATIONS' },
          {
            method: HTTPMethod.PUT,
            path: '/api/v1/category-translations/:categoryTranslationId',
            module: 'CATEGORY-TRANSLATIONS',
          },
          {
            method: HTTPMethod.DELETE,
            path: '/api/v1/category-translations/:categoryTranslationId',
            module: 'CATEGORY-TRANSLATIONS',
          },
          { method: HTTPMethod.GET, path: '/api/v1/languages', module: 'LANGUAGES' },
          { method: HTTPMethod.GET, path: '/api/v1/languages/:languageId', module: 'LANGUAGES' },
          { method: HTTPMethod.POST, path: '/api/v1/languages', module: 'LANGUAGES' },
          { method: HTTPMethod.PUT, path: '/api/v1/languages/:languageId', module: 'LANGUAGES' },
          { method: HTTPMethod.DELETE, path: '/api/v1/languages/:languageId', module: 'LANGUAGES' },
          { method: HTTPMethod.GET, path: '/api/v1/manage-orders', module: 'MANAGE-ORDERS' },
          { method: HTTPMethod.GET, path: '/api/v1/manage-orders/:orderId', module: 'MANAGE-ORDERS' },
          { method: HTTPMethod.PATCH, path: '/api/v1/manage-orders/:orderId/status', module: 'MANAGE-ORDERS' },
          { method: HTTPMethod.GET, path: '/api/v1/manage-product/products', module: 'MANAGE-PRODUCT' },
          { method: HTTPMethod.GET, path: '/api/v1/manage-product/products/:productId', module: 'MANAGE-PRODUCT' },
          { method: HTTPMethod.POST, path: '/api/v1/manage-product/products', module: 'MANAGE-PRODUCT' },
          { method: HTTPMethod.PUT, path: '/api/v1/manage-product/products/:productId', module: 'MANAGE-PRODUCT' },
          { method: HTTPMethod.DELETE, path: '/api/v1/manage-product/products/:productId', module: 'MANAGE-PRODUCT' },
          { method: HTTPMethod.GET, path: '/api/v1/orders', module: 'ORDERS' },
          { method: HTTPMethod.GET, path: '/api/v1/orders/:orderId', module: 'ORDERS' },
          { method: HTTPMethod.POST, path: '/api/v1/orders', module: 'ORDERS' },
          { method: HTTPMethod.PUT, path: '/api/v1/orders/:orderId/cancel', module: 'ORDERS' },
          { method: HTTPMethod.GET, path: '/api/v1/payment/:paymentId', module: 'PAYMENT' },
          { method: HTTPMethod.GET, path: '/api/v1/permissions', module: 'PERMISSIONS' },
          { method: HTTPMethod.GET, path: '/api/v1/permissions/:permissionId', module: 'PERMISSIONS' },
          { method: HTTPMethod.POST, path: '/api/v1/permissions', module: 'PERMISSIONS' },
          { method: HTTPMethod.PUT, path: '/api/v1/permissions/:permissionId', module: 'PERMISSIONS' },
          { method: HTTPMethod.DELETE, path: '/api/v1/permissions/:permissionId', module: 'PERMISSIONS' },
          {
            method: HTTPMethod.GET,
            path: '/api/v1/product-translations/:productTranslationId',
            module: 'PRODUCT-TRANSLATIONS',
          },
          { method: HTTPMethod.POST, path: '/api/v1/product-translations', module: 'PRODUCT-TRANSLATIONS' },
          {
            method: HTTPMethod.PUT,
            path: '/api/v1/product-translations/:productTranslationId',
            module: 'PRODUCT-TRANSLATIONS',
          },
          {
            method: HTTPMethod.DELETE,
            path: '/api/v1/product-translations/:productTranslationId',
            module: 'PRODUCT-TRANSLATIONS',
          },
          { method: HTTPMethod.GET, path: '/api/v1/roles', module: 'ROLES' },
          { method: HTTPMethod.GET, path: '/api/v1/roles/:roleId', module: 'ROLES' },
          { method: HTTPMethod.POST, path: '/api/v1/roles', module: 'ROLES' },
          { method: HTTPMethod.PUT, path: '/api/v1/roles/:roleId', module: 'ROLES' },
          { method: HTTPMethod.DELETE, path: '/api/v1/roles/:roleId', module: 'ROLES' },
          { method: HTTPMethod.GET, path: '/api/v1/users', module: 'USERS' },
          { method: HTTPMethod.GET, path: '/api/v1/users/:userId', module: 'USERS' },
          { method: HTTPMethod.POST, path: '/api/v1/users', module: 'USERS' },
          { method: HTTPMethod.PUT, path: '/api/v1/users/:userId', module: 'USERS' },
          { method: HTTPMethod.DELETE, path: '/api/v1/users/:userId', module: 'USERS' },
        ]),
      )
    } finally {
      await app.close()
    }
  }, 15_000)

  it('rejects empty route lists and duplicate route keys', async () => {
    await expect(syncPermissions(prismaService, [], { adminRoleName: testAdminRoleName })).rejects.toThrow(
      'no protected routes',
    )

    await expect(
      syncPermissions(prismaService, [baseRoutes[0], baseRoutes[0]], { adminRoleName: testAdminRoleName }),
    ).rejects.toThrow('duplicate route key')
  })

  it('previews changes in dry-run mode without writing to PostgreSQL or invalidating RBAC cache', async () => {
    const invalidateRole = jest.fn().mockResolvedValue(undefined)
    const preview = await syncPermissions(prismaService, baseRoutes, {
      dryRun: true,
      adminRoleName: testAdminRoleName,
      rbacCacheService: { invalidateRole } as unknown as RbacCacheService,
    })

    expect(preview.dryRun).toBe(true)
    expect(preview.adminRoleId).toBe(adminRoleId)
    expect(preview.totalScanned).toBe(3)
    expect(preview.toCreate).toHaveLength(3)
    expect(preview.createdCount).toBe(0)
    expect(preview.adminConnectedCount).toBe(3)
    expect(invalidateRole).not.toHaveBeenCalled()

    const createdInDb = await prismaService.permission.count({
      where: { path: { startsWith: `${testPrefix}/items` }, deletedAt: null },
    })
    expect(createdInDb).toBe(0)
  })

  it('rolls back the entire transaction when active ADMIN role is missing', async () => {
    const rollbackRoutes: SyncPermissionRoute[] = [
      { method: HTTPMethod.GET, path: `${testPrefix}/rollback-check`, module: 'ROLLBACK' },
    ]

    await expect(
      syncPermissions(prismaService, rollbackRoutes, { adminRoleName: missingAdminRoleName }),
    ).rejects.toThrow(`active role "${missingAdminRoleName}" not found`)

    const count = await prismaService.permission.count({
      where: { path: `${testPrefix}/rollback-check` },
    })
    expect(count).toBe(0)
  })

  it('syncs idempotently, preserves IDs/manual edits/manual ADMIN links, and reports extra permissions', async () => {
    const manualPerm = await prismaService.permission.create({
      data: {
        name: 'Manual extra permission',
        path: `${testPrefix}/manual-extra`,
        method: HTTPMethod.GET,
        module: 'MANUAL',
        description: 'Created manually before sync',
      },
    })

    await prismaService.role.update({
      where: { id: adminRoleId },
      data: { permissions: { connect: [{ id: manualPerm.id }] } },
    })

    const invalidateRole = jest.fn().mockResolvedValue(undefined)
    const rbacCacheMock = { invalidateRole } as unknown as RbacCacheService

    const first = await syncPermissions(prismaService, baseRoutes, {
      adminRoleName: testAdminRoleName,
      rbacCacheService: rbacCacheMock,
    })
    expect(first.createdCount).toBe(3)
    expect(first.adminConnectedCount).toBe(3)
    expect(first.extraActivePermissions.some((p) => p.id === manualPerm.id)).toBe(true)
    expect(invalidateRole).toHaveBeenCalledTimes(1)
    expect(invalidateRole).toHaveBeenCalledWith(adminRoleId)

    const firstRows = await prismaService.permission.findMany({
      where: { path: { startsWith: `${testPrefix}/items` }, deletedAt: null },
      orderBy: { id: 'asc' },
    })
    expect(firstRows).toHaveLength(3)
    expect(firstRows[0].createdById).toBeNull()
    expect(firstRows[0].module).toBe('ITEMS')

    await prismaService.permission.update({
      where: { id: firstRows[0].id },
      data: { name: 'Custom Edited Name', description: 'Custom description' },
    })

    const second = await syncPermissions(prismaService, baseRoutes, {
      adminRoleName: testAdminRoleName,
      rbacCacheService: rbacCacheMock,
    })
    expect(second.createdCount).toBe(0)
    expect(second.adminConnectedCount).toBe(0)
    expect(invalidateRole).toHaveBeenCalledTimes(1)

    const secondRows = await prismaService.permission.findMany({
      where: { path: { startsWith: `${testPrefix}/items` }, deletedAt: null },
      orderBy: { id: 'asc' },
    })
    expect(secondRows.map((row) => row.id)).toEqual(firstRows.map((row) => row.id))
    expect(secondRows[0].name).toBe('Custom Edited Name')
    expect(secondRows[0].description).toBe('Custom description')

    const adminRoleAfter = await prismaService.role.findUniqueOrThrow({
      where: { id: adminRoleId },
      include: { permissions: { where: { deletedAt: null }, select: { id: true } } },
    })
    const adminPermIds = new Set(adminRoleAfter.permissions.map((p) => p.id))
    expect(adminPermIds.has(manualPerm.id)).toBe(true)
    for (const row of secondRows) {
      expect(adminPermIds.has(row.id)).toBe(true)
    }
  })

  it('recreates soft-deleted permissions with a new ID, links ADMIN, and does not re-grant regular roles', async () => {
    const targetRoute = baseRoutes[1]
    const original = await prismaService.permission.findFirstOrThrow({
      where: { path: targetRoute.path, method: targetRoute.method, deletedAt: null },
    })

    await prismaService.role.update({
      where: { id: staffRoleId },
      data: { permissions: { connect: [{ id: original.id }] } },
    })

    await prismaService.permission.update({
      where: { id: original.id },
      data: { deletedAt: new Date() },
    })

    const resync = await syncPermissions(prismaService, baseRoutes, { adminRoleName: testAdminRoleName })
    expect(resync.createdCount).toBe(1)
    expect(resync.adminConnectedCount).toBe(1)

    const recreated = await prismaService.permission.findFirstOrThrow({
      where: { path: targetRoute.path, method: targetRoute.method, deletedAt: null },
    })
    expect(recreated.id).not.toBe(original.id)

    const [adminRoleAfter, staffRoleAfter] = await Promise.all([
      prismaService.role.findUniqueOrThrow({
        where: { id: adminRoleId },
        include: { permissions: { where: { deletedAt: null }, select: { id: true } } },
      }),
      prismaService.role.findUniqueOrThrow({
        where: { id: staffRoleId },
        include: { permissions: { where: { deletedAt: null }, select: { id: true } } },
      }),
    ])

    expect(adminRoleAfter.permissions.some((p) => p.id === recreated.id)).toBe(true)
    expect(staffRoleAfter.permissions.some((p) => p.id === recreated.id)).toBe(false)
  })

  it('handles concurrent overlapping sync calls safely with a single active row per route', async () => {
    const concurrentRoutes: SyncPermissionRoute[] = [
      { method: HTTPMethod.GET, path: `${testPrefix}/concurrent-a`, module: 'CONCURRENT' },
      { method: HTTPMethod.POST, path: `${testPrefix}/concurrent-b`, module: 'CONCURRENT' },
    ]

    await Promise.all([
      syncPermissions(prismaService, concurrentRoutes, { adminRoleName: testAdminRoleName }),
      syncPermissions(prismaService, concurrentRoutes, { adminRoleName: testAdminRoleName }),
    ])

    const activeRows = await prismaService.permission.findMany({
      where: { path: { startsWith: `${testPrefix}/concurrent-` }, deletedAt: null },
    })
    expect(activeRows).toHaveLength(2)

    const rerun = await syncPermissions(prismaService, concurrentRoutes, { adminRoleName: testAdminRoleName })
    expect(rerun.createdCount).toBe(0)
    expect(rerun.adminConnectedCount).toBe(0)
  })
})
