import { PrismaClient, UserStatus } from '@prisma/client'
import { envConfig } from '../src/shared/config/env.config'
import { RoleName } from '../src/shared/constants/role.constant'
import { HashingService } from '../src/shared/services/hashing.service'

const prisma = new PrismaClient()
const hashingService = new HashingService()

async function main() {
  const existingRoleCount = await prisma.role.count({
    where: { deletedAt: null },
  })

  if (existingRoleCount === 0) {
    await prisma.role.createMany({
      data: [
        { name: RoleName.Admin, description: 'Admin role' },
        { name: RoleName.Client, description: 'Client role' },
        { name: RoleName.Seller, description: 'Seller role' },
      ],
    })
    console.log('Created default roles: ADMIN, CLIENT, SELLER')
  } else {
    console.log(`Roles already exist (${existingRoleCount}), skipping role creation`)
  }

  const adminRole = await prisma.role.findFirstOrThrow({
    where: { name: RoleName.Admin, deletedAt: null },
  })

  const existingAdmin = await prisma.user.findFirst({
    where: { email: envConfig.ADMIN_EMAIL, deletedAt: null },
  })

  if (!existingAdmin) {
    const hashedPassword = await hashingService.hash(envConfig.ADMIN_PASSWORD)
    await prisma.user.create({
      data: {
        email: envConfig.ADMIN_EMAIL,
        name: envConfig.ADMIN_NAME,
        password: hashedPassword,
        phoneNumber: envConfig.ADMIN_PHONE_NUMBER,
        roleId: adminRole.id,
        status: UserStatus.ACTIVE,
      },
    })
    console.log(`Created default Admin user: ${envConfig.ADMIN_EMAIL}`)
  } else {
    console.log(`Admin user already exists (${envConfig.ADMIN_EMAIL}), skipping`)
  }
}

main()
  .catch((error) => {
    console.error('Seed failed:', error)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
