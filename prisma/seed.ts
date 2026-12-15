import { PrismaClient, UserStatus } from '@prisma/client'
import { envConfig } from 'src/shared/config/env.config'
import { RoleName } from 'src/shared/constants/role.constant'
import { HashingService } from 'src/shared/services/hashing.service'

export const SYSTEM_ROLES = [
  { name: RoleName.Admin, description: 'Admin role' },
  { name: RoleName.Client, description: 'Client role' },
  { name: RoleName.Seller, description: 'Seller role' },
] as const

export const SYSTEM_LANGUAGES = [
  { id: 'en', name: 'English' },
  { id: 'vi', name: 'Vietnamese' },
] as const

export interface SystemSeedConfig {
  adminEmail: string
  adminName: string
  adminPassword: string
  adminPhoneNumber: string
}

export interface SystemSeedCliArgs {
  syncPasswords: boolean
}

export interface SystemSeedOptions {
  syncPasswords?: boolean
  nodeEnv?: string
  hasExplicitAdminPassword?: boolean
}

export interface SystemSeedResult {
  createdRoles: string[]
  adminCreated: boolean
  adminPasswordUpdated: boolean
  adminUserId: number
  createdLanguages: string[]
  restoredLanguages: string[]
}

const defaultHashingService = new HashingService()

export function parseSystemSeedCliArgs(argv: string[]): SystemSeedCliArgs {
  let syncPasswords = false
  const unknownArgs: string[] = []

  for (const arg of argv) {
    if (arg === '--sync-passwords') {
      syncPasswords = true
    } else if (arg === '--') {
      continue
    } else {
      unknownArgs.push(arg)
    }
  }

  if (unknownArgs.length > 0) {
    throw new Error(`Unknown CLI argument(s) for seed: ${unknownArgs.join(', ')}. Supported flags: --sync-passwords`)
  }

  return { syncPasswords }
}

export async function seedSystem(
  prisma: PrismaClient,
  config: SystemSeedConfig = {
    adminEmail: envConfig.ADMIN_EMAIL,
    adminName: envConfig.ADMIN_NAME,
    adminPassword: envConfig.ADMIN_PASSWORD,
    adminPhoneNumber: envConfig.ADMIN_PHONE_NUMBER,
  },
  hashingService: HashingService = defaultHashingService,
  options: SystemSeedOptions = {},
): Promise<SystemSeedResult> {
  const syncPasswords = options.syncPasswords ?? false
  const nodeEnv = options.nodeEnv ?? envConfig.NODE_ENV
  const hasExplicitAdminPassword =
    options.hasExplicitAdminPassword ?? Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.trim())

  if (syncPasswords && nodeEnv.trim().toLowerCase() === 'production' && !hasExplicitAdminPassword) {
    throw new Error('Refusing to run --sync-passwords in production without explicit ADMIN_PASSWORD env var.')
  }

  const createdRoles: string[] = []

  for (const roleSpec of SYSTEM_ROLES) {
    const existingRole = await prisma.role.findFirst({
      where: { name: roleSpec.name, deletedAt: null },
      select: { id: true },
    })

    if (!existingRole) {
      await prisma.role.create({
        data: {
          name: roleSpec.name,
          description: roleSpec.description,
          isActive: true,
        },
      })
      createdRoles.push(roleSpec.name)
    }
  }

  const adminRole = await prisma.role.findFirstOrThrow({
    where: { name: RoleName.Admin, deletedAt: null },
    select: { id: true },
  })

  let adminUser = await prisma.user.findFirst({
    where: { email: config.adminEmail, deletedAt: null },
    select: { id: true, password: true },
  })
  let adminCreated = false
  let adminPasswordUpdated = false

  if (!adminUser) {
    const hashedPassword = await hashingService.hash(config.adminPassword)
    adminUser = await prisma.user.create({
      data: {
        email: config.adminEmail,
        name: config.adminName,
        password: hashedPassword,
        phoneNumber: config.adminPhoneNumber,
        roleId: adminRole.id,
        status: UserStatus.ACTIVE,
      },
      select: { id: true, password: true },
    })
    adminCreated = true
  } else if (syncPasswords) {
    const alreadyMatches = await hashingService.compare(config.adminPassword, adminUser.password)
    if (!alreadyMatches) {
      const hashedPassword = await hashingService.hash(config.adminPassword)
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: adminUser!.id },
          data: {
            password: hashedPassword,
            updatedById: adminUser!.id,
          },
        })
        await tx.refreshToken.deleteMany({ where: { userId: adminUser!.id } })
      })
      adminPasswordUpdated = true
    }
  }

  const createdLanguages: string[] = []
  const restoredLanguages: string[] = []

  for (const langSpec of SYSTEM_LANGUAGES) {
    const existingLanguage = await prisma.language.findUnique({
      where: { id: langSpec.id },
      select: { id: true, deletedAt: true },
    })

    if (!existingLanguage) {
      await prisma.language.create({
        data: {
          id: langSpec.id,
          name: langSpec.name,
          createdById: adminUser.id,
          updatedById: adminUser.id,
        },
      })
      createdLanguages.push(langSpec.id)
    } else if (existingLanguage.deletedAt !== null) {
      await prisma.language.update({
        where: { id: langSpec.id },
        data: {
          name: langSpec.name,
          deletedAt: null,
          deletedById: null,
          updatedById: adminUser.id,
        },
      })
      restoredLanguages.push(langSpec.id)
    }
  }

  return {
    createdRoles,
    adminCreated,
    adminPasswordUpdated,
    adminUserId: adminUser.id,
    createdLanguages,
    restoredLanguages,
  }
}

async function main() {
  const { syncPasswords } = parseSystemSeedCliArgs(process.argv.slice(2))
  const prisma = new PrismaClient()

  try {
    const result = await seedSystem(prisma, undefined, undefined, { syncPasswords })

    if (result.createdRoles.length > 0) {
      console.log(`[seed] Created default roles: ${result.createdRoles.join(', ')}`)
    } else {
      console.log('[seed] Default roles already exist, skipping')
    }

    if (result.adminCreated) {
      console.log(`[seed] Created default Admin user: ${envConfig.ADMIN_EMAIL}`)
    } else if (result.adminPasswordUpdated) {
      console.log(`[seed] Updated Admin password & revoked active refresh tokens (${envConfig.ADMIN_EMAIL})`)
    } else {
      console.log(`[seed] Admin user already exists (${envConfig.ADMIN_EMAIL}), skipping`)
    }

    if (result.createdLanguages.length > 0) {
      console.log(`[seed] Created default languages: ${result.createdLanguages.join(', ')}`)
    }
    if (result.restoredLanguages.length > 0) {
      console.log(`[seed] Restored soft-deleted languages: ${result.restoredLanguages.join(', ')}`)
    }
    if (result.createdLanguages.length === 0 && result.restoredLanguages.length === 0) {
      console.log('[seed] Default languages (en, vi) already exist, skipping')
    }
  } finally {
    await prisma.$disconnect()
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('[seed] Failed:', error)
    process.exit(1)
  })
}
