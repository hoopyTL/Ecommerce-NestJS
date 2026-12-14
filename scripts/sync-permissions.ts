import { Module, RequestMethod } from '@nestjs/common'
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants'
import { DiscoveryModule, DiscoveryService, MetadataScanner, NestFactory } from '@nestjs/core'
import { Prisma } from '@prisma/client'
import { AppModule } from 'src/app.module'
import { envConfig } from 'src/shared/config/env.config'
import { IS_PUBLIC_KEY, SKIP_PERMISSION_KEY } from 'src/shared/constants/auth.constant'
import { HTTPMethod, HTTPMethodType } from 'src/shared/constants/http-method.constant'
import { RoleName } from 'src/shared/constants/role.constant'
import { PrismaService } from 'src/shared/services/prisma.service'
import { RbacCacheService } from 'src/shared/services/rbac-cache.service'

export interface SyncPermissionRoute {
  path: string
  method: HTTPMethodType
  module: string
}

export interface ExtraActivePermission {
  id: number
  path: string
  method: HTTPMethodType
  module: string
}

export interface PermissionSyncResult {
  dryRun: boolean
  adminRoleId: number
  totalScanned: number
  toCreate: SyncPermissionRoute[]
  createdCount: number
  adminConnectedCount: number
  extraActivePermissions: ExtraActivePermission[]
}

export interface PermissionSyncOptions {
  dryRun?: boolean
  adminRoleName?: string
  rbacCacheService?: RbacCacheService
}

const UNSUPPORTED_PATH_PATTERN = /[*+?()]/

const REQUEST_METHOD_MAP: Partial<Record<RequestMethod, HTTPMethodType>> = {
  [RequestMethod.GET]: HTTPMethod.GET,
  [RequestMethod.POST]: HTTPMethod.POST,
  [RequestMethod.PUT]: HTTPMethod.PUT,
  [RequestMethod.DELETE]: HTTPMethod.DELETE,
  [RequestMethod.PATCH]: HTTPMethod.PATCH,
  [RequestMethod.OPTIONS]: HTTPMethod.OPTIONS,
  [RequestMethod.HEAD]: HTTPMethod.HEAD,
}

@Module({
  imports: [AppModule, DiscoveryModule],
})
export class PermissionSyncCliModule {}

function makePermissionKey(method: string, path: string): string {
  return `${method} ${path}`
}

function getMetadataOverride<T>(key: string, handler: object, controller: object): T | undefined {
  const handlerValue = Reflect.getMetadata(key, handler) as T | undefined
  return handlerValue !== undefined ? handlerValue : (Reflect.getMetadata(key, controller) as T | undefined)
}

function normalizePathSegments(rawPath: string): string[] {
  return rawPath
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
}

function validatePath(rawPath: unknown, routeLabel: string, kind: 'controller' | 'handler'): string {
  if (typeof rawPath !== 'string' || UNSUPPORTED_PATH_PATTERN.test(rawPath)) {
    throw new Error(`Unsupported ${kind} path at ${routeLabel}: ${JSON.stringify(rawPath)}`)
  }
  return rawPath
}

function validateRoutes(routes: SyncPermissionRoute[]): void {
  if (routes.length === 0) {
    throw new Error('Permission sync aborted: no protected routes found')
  }

  const seenKeys = new Set<string>()
  for (const route of routes) {
    const key = makePermissionKey(route.method, route.path)
    if (seenKeys.has(key)) {
      throw new Error(`Permission sync aborted: duplicate route key "${key}"`)
    }
    seenKeys.add(key)
  }
}

async function findActiveAdminRole(client: PrismaService | Prisma.TransactionClient, adminRoleName: string) {
  const adminRole = await client.role.findFirst({
    where: {
      name: adminRoleName,
      isActive: true,
      deletedAt: null,
    },
    select: {
      id: true,
      permissions: {
        where: { deletedAt: null },
        select: { id: true },
      },
    },
  })

  if (!adminRole) {
    throw new Error(`Permission sync aborted: active role "${adminRoleName}" not found`)
  }

  return adminRole
}

export function collectProtectedRoutes(
  discoveryService: DiscoveryService,
  metadataScanner: MetadataScanner,
  prefix: string,
): SyncPermissionRoute[] {
  const routes: SyncPermissionRoute[] = []
  const prefixSegments = normalizePathSegments(prefix)

  for (const wrapper of discoveryService.getControllers()) {
    const controller = wrapper.metatype
    const instance = wrapper.instance as object | undefined
    if (!controller || !instance) {
      continue
    }

    const prototype = Object.getPrototypeOf(instance) as object
    const controllerName = controller.name || 'AnonymousController'

    for (const methodName of metadataScanner.getAllMethodNames(prototype)) {
      const descriptor = Object.getOwnPropertyDescriptor(prototype, methodName)
      const handler = descriptor?.value as object | undefined
      if (typeof handler !== 'function') {
        continue
      }

      const rawMethod = Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod | undefined
      if (rawMethod === undefined) {
        continue
      }

      if (
        getMetadataOverride<boolean>(IS_PUBLIC_KEY, handler, controller) ||
        getMetadataOverride<boolean>(SKIP_PERMISSION_KEY, handler, controller)
      ) {
        continue
      }

      const routeLabel = `${controllerName}.${methodName}`
      const method = REQUEST_METHOD_MAP[rawMethod]
      if (!method) {
        throw new Error(`Unsupported HTTP method at ${routeLabel}: ${String(rawMethod)}`)
      }

      const controllerPath = validatePath(Reflect.getMetadata(PATH_METADATA, controller), routeLabel, 'controller')
      const handlerPath = validatePath(Reflect.getMetadata(PATH_METADATA, handler), routeLabel, 'handler')

      const controllerSegments = normalizePathSegments(controllerPath)
      const handlerSegments = normalizePathSegments(handlerPath)

      routes.push({
        method,
        path: `/${[...prefixSegments, ...controllerSegments, ...handlerSegments].join('/')}`,
        module: (controllerSegments[0] ?? handlerSegments[0] ?? '').toUpperCase(),
      })
    }
  }

  return routes
}

export async function syncPermissions(
  prismaService: PrismaService,
  routes: SyncPermissionRoute[],
  options: PermissionSyncOptions = {},
): Promise<PermissionSyncResult> {
  const dryRun = options.dryRun ?? false
  const adminRoleName = options.adminRoleName ?? RoleName.Admin

  validateRoutes(routes)
  const scannedKeys = new Set(routes.map((route) => makePermissionKey(route.method, route.path)))

  if (dryRun) {
    const [activePermissions, adminRole] = await Promise.all([
      prismaService.permission.findMany({
        where: { deletedAt: null },
        select: { id: true, path: true, method: true, module: true },
      }),
      findActiveAdminRole(prismaService, adminRoleName),
    ])

    const activeByKey = new Map(activePermissions.map((perm) => [makePermissionKey(perm.method, perm.path), perm]))
    const adminPermissionIds = new Set(adminRole.permissions.map((perm) => perm.id))
    const toCreate = routes.filter((route) => !activeByKey.has(makePermissionKey(route.method, route.path)))
    const extraActivePermissions = activePermissions.filter(
      (perm) => !scannedKeys.has(makePermissionKey(perm.method, perm.path)),
    )

    let adminMissingCount = toCreate.length
    for (const route of routes) {
      const existing = activeByKey.get(makePermissionKey(route.method, route.path))
      if (existing && !adminPermissionIds.has(existing.id)) {
        adminMissingCount += 1
      }
    }

    return {
      dryRun: true,
      adminRoleId: adminRole.id,
      totalScanned: routes.length,
      toCreate,
      createdCount: 0,
      adminConnectedCount: adminMissingCount,
      extraActivePermissions,
    }
  }

  const result = await prismaService.$transaction(async (tx) => {
    const existingActive = await tx.permission.findMany({
      where: { deletedAt: null },
      select: { id: true, path: true, method: true, module: true },
    })

    const existingKeys = new Set(existingActive.map((perm) => makePermissionKey(perm.method, perm.path)))
    const toCreate = routes.filter((route) => !existingKeys.has(makePermissionKey(route.method, route.path)))
    const extraActivePermissions = existingActive.filter(
      (perm) => !scannedKeys.has(makePermissionKey(perm.method, perm.path)),
    )

    let createdCount = 0
    if (toCreate.length > 0) {
      const result = await tx.permission.createMany({
        data: toCreate.map((route) => ({
          name: `${route.method} ${route.path}`,
          path: route.path,
          method: route.method,
          module: route.module,
          description: '',
          createdById: null,
          updatedById: null,
        })),
        skipDuplicates: true,
      })
      createdCount = result.count
    }

    const activeMatching = await tx.permission.findMany({
      where: {
        deletedAt: null,
        OR: routes.map((route) => ({ path: route.path, method: route.method })),
      },
      select: { id: true },
    })

    const adminRole = await findActiveAdminRole(tx, adminRoleName)
    const adminPermissionIds = new Set(adminRole.permissions.map((perm) => perm.id))
    const missingAdminPermissionIds = activeMatching.map((perm) => perm.id).filter((id) => !adminPermissionIds.has(id))

    if (missingAdminPermissionIds.length > 0) {
      await tx.role.update({
        where: { id: adminRole.id },
        data: {
          permissions: {
            connect: missingAdminPermissionIds.map((id) => ({ id })),
          },
        },
      })
    }

    return {
      dryRun: false,
      adminRoleId: adminRole.id,
      totalScanned: routes.length,
      toCreate,
      createdCount,
      adminConnectedCount: missingAdminPermissionIds.length,
      extraActivePermissions,
    }
  })

  if (result.adminConnectedCount > 0 && options.rbacCacheService) {
    await options.rbacCacheService.invalidateRole(result.adminRoleId)
  }

  return result
}

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const app = await NestFactory.createApplicationContext(PermissionSyncCliModule, {
    logger: ['error', 'warn'],
  })

  try {
    const discoveryService = app.get(DiscoveryService)
    const metadataScanner = app.get(MetadataScanner)
    const prismaService = app.get(PrismaService)

    const routes = collectProtectedRoutes(discoveryService, metadataScanner, envConfig.API_PREFIX)
    const rbacCacheService = !dryRun && envConfig.REDIS_URL ? app.get(RbacCacheService) : undefined
    const result = await syncPermissions(prismaService, routes, { dryRun, rbacCacheService })

    console.log(`[permissions:sync] Mode: ${dryRun ? 'DRY-RUN' : 'APPLIED'}`)
    console.log(`[permissions:sync] Scanned protected routes: ${result.totalScanned}`)
    console.log(`[permissions:sync] Missing permissions to create: ${result.toCreate.length}`)
    if (!dryRun) {
      console.log(`[permissions:sync] Permissions created: ${result.createdCount}`)
    }
    console.log(
      `[permissions:sync] ADMIN role links ${dryRun ? 'to connect' : 'connected'}: ${result.adminConnectedCount}`,
    )

    if (result.toCreate.length > 0) {
      console.log('[permissions:sync] Routes to create:')
      for (const route of result.toCreate) {
        console.log(`  + [${route.module}] ${route.method} ${route.path}`)
      }
    }

    if (result.extraActivePermissions.length > 0) {
      console.log(
        `[permissions:sync] Active permissions outside scanned catalog (${result.extraActivePermissions.length}):`,
      )
      for (const perm of result.extraActivePermissions) {
        console.log(`  ! #${perm.id} [${perm.module}] ${perm.method} ${perm.path}`)
      }
    }
  } finally {
    await app.close()
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('[permissions:sync] Failed:', error)
    process.exit(1)
  })
}
