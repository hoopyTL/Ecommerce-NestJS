import { INestApplication } from '@nestjs/common'
import { DiscoveryModule, DiscoveryService, MetadataScanner } from '@nestjs/core'
import { Test, TestingModule } from '@nestjs/testing'
import { UserStatus } from '@prisma/client'
import * as request from 'supertest'
import { App } from 'supertest/types'
import { AppModule } from 'src/app.module'
import { envConfig } from 'src/shared/config/env.config'
import { RoleName } from 'src/shared/constants/role.constant'
import { HashingService } from 'src/shared/services/hashing.service'
import { PrismaService } from 'src/shared/services/prisma.service'
import { TokenService } from 'src/shared/services/token.service'
import { collectProtectedRoutes, syncPermissions } from '../scripts/sync-permissions'

interface BrandTranslationPayload {
  id: number
  brandId: number
  languageId: string
  name: string
  description: string
}

interface BrandPayload {
  id: number
  name: string
  logo: string
  brandTranslations?: BrandTranslationPayload[]
}

interface Envelope<T> {
  data: T
}

interface PaginatedBrands {
  data: BrandPayload[]
  totalItems: number
  page: number
  limit: number
  totalPages: number
}

interface ErrorBody {
  statusCode: number
  message: Array<{ message: string; path: string }> | string
}

describe('Brand & BrandTranslation Modules (e2e)', () => {
  const runId = `brand_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const apiPrefix = `/${envConfig.API_PREFIX.replace(/^\/+|\/+$/g, '')}`
  const viLangId = 'vi'
  const enLangId = 'en'

  let app: INestApplication<App>
  let prismaService: PrismaService
  let hashingService: HashingService
  let tokenService: TokenService

  let adminUserId: number
  let clientUserId: number
  let adminToken: string
  let clientToken: string

  const createdBrandIds: number[] = []
  const createdLanguageIds: string[] = []

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule, DiscoveryModule],
    }).compile()

    app = moduleFixture.createNestApplication()
    app.setGlobalPrefix(envConfig.API_PREFIX)
    await app.init()

    prismaService = app.get(PrismaService)
    hashingService = app.get(HashingService)
    tokenService = app.get(TokenService)

    const discoveryService = app.get(DiscoveryService)
    const metadataScanner = app.get(MetadataScanner)
    const routes = collectProtectedRoutes(discoveryService, metadataScanner, envConfig.API_PREFIX)
    await syncPermissions(prismaService, routes)

    const [adminRole, clientRole, hashedPassword] = await Promise.all([
      prismaService.role.findFirstOrThrow({
        where: { name: RoleName.Admin, isActive: true, deletedAt: null },
      }),
      prismaService.role.findFirstOrThrow({
        where: { name: RoleName.Client, isActive: true, deletedAt: null },
      }),
      hashingService.hash('BrandTest@123'),
    ])

    const [adminUser, clientUser] = await Promise.all([
      prismaService.user.create({
        data: {
          email: `brand-admin-${runId}@example.com`,
          name: 'Brand Test Admin',
          password: hashedPassword,
          phoneNumber: '0901112233',
          status: UserStatus.ACTIVE,
          roleId: adminRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `brand-client-${runId}@example.com`,
          name: 'Brand Test Client',
          password: hashedPassword,
          phoneNumber: '0904445566',
          status: UserStatus.ACTIVE,
          roleId: clientRole.id,
        },
      }),
    ])

    adminUserId = adminUser.id
    clientUserId = clientUser.id

    ;[adminToken, clientToken] = await Promise.all([
      tokenService.signAccessToken({
        userId: adminUser.id,
        deviceId: 1,
        roleId: adminRole.id,
        roleName: adminRole.name,
      }),
      tokenService.signAccessToken({
        userId: clientUser.id,
        deviceId: 1,
        roleId: clientRole.id,
        roleName: clientRole.name,
      }),
    ])

    for (const lang of [
      { id: viLangId, name: 'Vietnamese' },
      { id: enLangId, name: 'English' },
    ]) {
      const existing = await prismaService.language.findUnique({ where: { id: lang.id } })
      if (!existing) {
        await prismaService.language.create({
          data: { id: lang.id, name: lang.name, createdById: adminUserId, updatedById: adminUserId },
        })
        createdLanguageIds.push(lang.id)
      }
    }
  })

  afterAll(async () => {
    if (createdBrandIds.length > 0) {
      await prismaService.brandTranslation.deleteMany({
        where: { brandId: { in: createdBrandIds } },
      })
      await prismaService.brand.deleteMany({
        where: { id: { in: createdBrandIds } },
      })
    }
    if (createdLanguageIds.length > 0) {
      await prismaService.language.deleteMany({
        where: { id: { in: createdLanguageIds } },
      })
    }
    await prismaService.user.deleteMany({
      where: { id: { in: [adminUserId, clientUserId] } },
    })
    await app.close()
  })

  it('Case 1: supports Brand & BrandTranslation CRUD and @IsPublic() i18n filtering (vi/en/all)', async () => {
    const createBrandRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/brands`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Brand ${runId}`,
        logo: 'https://cdn.example.com/brand.png',
      })
      .expect(201)

    const brandId = (createBrandRes.body as Envelope<BrandPayload>).data.id
    createdBrandIds.push(brandId)

    const createViRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/brand-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        brandId,
        languageId: viLangId,
        name: `Thuong hieu ${runId}`,
        description: 'Mo ta tieng Viet',
      })
      .expect(201)

    const viTranslationId = (createViRes.body as Envelope<BrandTranslationPayload>).data.id

    await request(app.getHttpServer())
      .post(`${apiPrefix}/brand-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        brandId,
        languageId: enLangId,
        name: `Brand EN ${runId}`,
        description: 'English description',
      })
      .expect(201)

    await request(app.getHttpServer())
      .get(`${apiPrefix}/brand-translations/${viTranslationId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    await request(app.getHttpServer())
      .put(`${apiPrefix}/brand-translations/${viTranslationId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        brandId,
        languageId: viLangId,
        name: `Thuong hieu Cap Nhat ${runId}`,
        description: 'Mo ta da cap nhat',
      })
      .expect(200)

    // @IsPublic() GET /brands/:brandId with Accept-Language: viLangId
    const detailViRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/brands/${brandId}`)
      .set('Accept-Language', viLangId)
      .expect(200)

    const detailViData = (detailViRes.body as Envelope<BrandPayload>).data
    expect(detailViData.brandTranslations).toHaveLength(1)
    expect(detailViData.brandTranslations?.[0].languageId).toBe(viLangId)
    expect(detailViData.brandTranslations?.[0].name).toBe(`Thuong hieu Cap Nhat ${runId}`)

    // @IsPublic() GET /brands/:brandId with ?lang=enLangId
    const detailEnRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/brands/${brandId}?lang=${enLangId}`)
      .expect(200)

    const detailEnData = (detailEnRes.body as Envelope<BrandPayload>).data
    expect(detailEnData.brandTranslations).toHaveLength(1)
    expect(detailEnData.brandTranslations?.[0].languageId).toBe(enLangId)

    // @IsPublic() GET /brands?lang=all returns all active translations
    const listAllRes = await request(app.getHttpServer()).get(`${apiPrefix}/brands?lang=all`).expect(200)

    const listAllData = (listAllRes.body as Envelope<PaginatedBrands>).data
    const matchedBrand = listAllData.data.find((b) => b.id === brandId)
    expect(matchedBrand).toBeDefined()
    expect(matchedBrand?.brandTranslations).toHaveLength(2)
  })

  it('Case 2: enforces RBAC 403 for CLIENT, blocks P2002 duplicate, and blocks soft-deleted Brand FK', async () => {
    await request(app.getHttpServer())
      .post(`${apiPrefix}/brands`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ name: 'Forbidden Brand', logo: 'https://cdn.example.com/f.png' })
      .expect(403)

    await request(app.getHttpServer())
      .post(`${apiPrefix}/brand-translations`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ brandId: 1, languageId: viLangId, name: 'Forbidden', description: 'Forbidden' })
      .expect(403)

    const brandRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/brands`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Brand Case2 ${runId}`, logo: 'https://cdn.example.com/c2.png' })
      .expect(201)

    const brandId = (brandRes.body as Envelope<BrandPayload>).data.id
    createdBrandIds.push(brandId)

    await request(app.getHttpServer())
      .post(`${apiPrefix}/brand-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ brandId, languageId: viLangId, name: 'First', description: 'First' })
      .expect(201)

    // Duplicate active (brandId, languageId) -> P2002 -> 422
    const dupRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/brand-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ brandId, languageId: viLangId, name: 'Duplicate', description: 'Duplicate' })
      .expect(422)

    const dupBody = dupRes.body as ErrorBody
    expect(dupBody.message).toEqual(
      expect.arrayContaining([expect.objectContaining({ message: 'Error.BrandTranslationAlreadyExists' })]),
    )

    // Soft-delete Brand then try creating BrandTranslation pointing to it -> 404
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/brands/${brandId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    await request(app.getHttpServer())
      .post(`${apiPrefix}/brand-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ brandId, languageId: enLangId, name: 'Orphan', description: 'Orphan' })
      .expect(404)
  })

  it('Case 3: cascades soft-delete to BrandTranslations and allows recreating after translation soft-delete', async () => {
    const brandRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/brands`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Brand Case3 ${runId}`, logo: 'https://cdn.example.com/c3.png' })
      .expect(201)

    const brandId = (brandRes.body as Envelope<BrandPayload>).data.id
    createdBrandIds.push(brandId)

    const transRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/brand-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ brandId, languageId: viLangId, name: 'Initial Vi', description: 'Desc' })
      .expect(201)

    const transId = (transRes.body as Envelope<BrandTranslationPayload>).data.id

    // Soft-delete translation, then recreate with same (brandId, languageId) -> 201 thanks to Partial Unique Index
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/brand-translations/${transId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    const recreatedRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/brand-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ brandId, languageId: viLangId, name: 'Recreated Vi', description: 'Desc 2' })
      .expect(201)

    const recreatedId = (recreatedRes.body as Envelope<BrandTranslationPayload>).data.id

    // Cascade soft-delete Brand -> BrandTranslation child is also soft-deleted
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/brands/${brandId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    await request(app.getHttpServer())
      .get(`${apiPrefix}/brand-translations/${recreatedId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404)

    const dbChild = await prismaService.brandTranslation.findUnique({ where: { id: recreatedId } })
    expect(dbChild?.deletedAt).not.toBeNull()
  })

  it('Case 4 (Break-it): handles 5 concurrent POST /brand-translations with exactly 1 created (201) and 4 rejected', async () => {
    const brandRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/brands`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Brand Case4 ${runId}`, logo: 'https://cdn.example.com/c4.png' })
      .expect(201)

    const brandId = (brandRes.body as Envelope<BrandPayload>).data.id
    createdBrandIds.push(brandId)

    const requests = Array.from({ length: 5 }, (_, idx) =>
      request(app.getHttpServer())
        .post(`${apiPrefix}/brand-translations`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          brandId,
          languageId: viLangId,
          name: `Concurrent ${idx}`,
          description: `Concurrent desc ${idx}`,
        }),
    )

    const responses = await Promise.all(requests)
    const createdCount = responses.filter((r) => r.status === 201).length
    const rejectedCount = responses.filter((r) => r.status === 422).length

    expect(createdCount).toBe(1)
    expect(rejectedCount).toBe(4)
  })
})
