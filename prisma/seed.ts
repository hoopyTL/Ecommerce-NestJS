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

export interface SystemSeedResult {
  createdRoles: string[]
  adminCreated: boolean
  adminUserId: number
  createdLanguages: string[]
  restoredLanguages: string[]
}

const defaultHashingService = new HashingService()

export async function seedSystem(
  prisma: PrismaClient,
  config: SystemSeedConfig = {
    adminEmail: envConfig.ADMIN_EMAIL,
    adminName: envConfig.ADMIN_NAME,
    adminPassword: envConfig.ADMIN_PASSWORD,
    adminPhoneNumber: envConfig.ADMIN_PHONE_NUMBER,
  },
  hashingService: HashingService = defaultHashingService,
): Promise<SystemSeedResult> {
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
    select: { id: true },
  })
  let adminCreated = false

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
      select: { id: true },
    })
    adminCreated = true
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
    adminUserId: adminUser.id,
    createdLanguages,
    restoredLanguages,
  }
}

async function main() {
  const prisma = new PrismaClient()

  try {
    const result = await seedSystem(prisma)

    if (result.createdRoles.length > 0) {
      console.log(`[seed] Created default roles: ${result.createdRoles.join(', ')}`)
    } else {
      console.log('[seed] Default roles already exist, skipping')
    }

    if (result.adminCreated) {
      console.log(`[seed] Created default Admin user: ${envConfig.ADMIN_EMAIL}`)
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
