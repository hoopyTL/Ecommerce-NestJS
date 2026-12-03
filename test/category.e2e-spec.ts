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

interface CategoryTranslationPayload {
  id: number
  categoryId: number
  languageId: string
  name: string
  description: string
}

interface CategoryPayload {
  id: number
  name: string
  logo: string | null
  parentCategoryId: number | null
  categoryTranslations?: CategoryTranslationPayload[]
}

interface Envelope<T> {
  data: T
}

interface CategoriesListPayload {
  data: CategoryPayload[]
  totalItems: number
}

interface ErrorBody {
  statusCode: number
  message: Array<{ message: string; path: string }> | string
}

describe('Category & CategoryTranslation Modules (e2e)', () => {
  const runId = `cat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const apiPrefix = `/${envConfig.API_PREFIX.replace(/^\/+|\/+$/g, '')}`
  const viLangId = 'vi'
  const enLangId = 'en'
  const deletedLangId = `d${Math.random().toString(36).slice(2, 8)}`

  let app: INestApplication<App>
  let prismaService: PrismaService
  let hashingService: HashingService
  let tokenService: TokenService

  let adminUserId: number
  let clientUserId: number
  let adminToken: string
  let clientToken: string

  const createdCategoryIds: number[] = []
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
      hashingService.hash('CategoryTest@123'),
    ])

    const [adminUser, clientUser] = await Promise.all([
      prismaService.user.create({
        data: {
          email: `cat-admin-${runId}@example.com`,
          name: 'Category Test Admin',
          password: hashedPassword,
          phoneNumber: '0901112233',
          status: UserStatus.ACTIVE,
          roleId: adminRole.id,
        },
      }),
      prismaService.user.create({
        data: {
          email: `cat-client-${runId}@example.com`,
          name: 'Category Test Client',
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

    await prismaService.language.create({
      data: {
        id: deletedLangId,
        name: 'Soft Deleted Lang',
        createdById: adminUserId,
        updatedById: adminUserId,
        deletedAt: new Date(),
        deletedById: adminUserId,
      },
    })
    createdLanguageIds.push(deletedLangId)
  })

  afterAll(async () => {
    if (createdCategoryIds.length > 0) {
      await prismaService.categoryTranslation.deleteMany({
        where: { categoryId: { in: createdCategoryIds } },
      })
      await prismaService.category.deleteMany({
        where: { id: { in: createdCategoryIds }, parentCategoryId: { not: null } },
      })
      await prismaService.category.deleteMany({
        where: { id: { in: createdCategoryIds } },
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

  it('Case 1: supports Category & CategoryTranslation CRUD, nullable logo, @IsPublic() i18n, and parentCategoryId filtering', async () => {
    // Root category with omitted logo -> logo defaults to null
    const createRootRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/categories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Root ${runId}`,
      })
      .expect(201)

    const rootCategory = (createRootRes.body as Envelope<CategoryPayload>).data
    expect(rootCategory.logo).toBeNull()
    expect(rootCategory.parentCategoryId).toBeNull()
    createdCategoryIds.push(rootCategory.id)

    // Child category with logo and parentCategoryId
    const createChildRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/categories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Child ${runId}`,
        logo: 'https://cdn.example.com/child.png',
        parentCategoryId: rootCategory.id,
      })
      .expect(201)

    const childCategory = (createChildRes.body as Envelope<CategoryPayload>).data
    expect(childCategory.parentCategoryId).toBe(rootCategory.id)
    expect(childCategory.logo).toBe('https://cdn.example.com/child.png')
    createdCategoryIds.push(childCategory.id)

    // Update root category (explicit null logo)
    const updateRootRes = await request(app.getHttpServer())
      .put(`${apiPrefix}/categories/${rootCategory.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: `Root Updated ${runId}`,
        logo: null,
      })
      .expect(200)
    expect((updateRootRes.body as Envelope<CategoryPayload>).data.name).toBe(`Root Updated ${runId}`)

    // Partial update child category (omit parentCategoryId and logo) -> preserves existing parentCategoryId and logo
    const updateChildRes = await request(app.getHttpServer())
      .put(`${apiPrefix}/categories/${childCategory.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Child Renamed',
      })
      .expect(200)
    const updatedChild = (updateChildRes.body as Envelope<CategoryPayload>).data
    expect(updatedChild.name).toBe('Child Renamed')
    expect(updatedChild.parentCategoryId).toBe(rootCategory.id)
    expect(updatedChild.logo).toBe('https://cdn.example.com/child.png')

    // Translations for root (vi & en) and child (vi)
    const createRootViRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/category-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: rootCategory.id,
        languageId: viLangId,
        name: `Danh muc goc ${runId}`,
        description: 'Mo ta tieng Viet',
      })
      .expect(201)

    const rootViId = (createRootViRes.body as Envelope<CategoryTranslationPayload>).data.id

    await request(app.getHttpServer())
      .post(`${apiPrefix}/category-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: rootCategory.id,
        languageId: enLangId,
        name: `Root EN ${runId}`,
        description: 'English root description',
      })
      .expect(201)

    await request(app.getHttpServer())
      .post(`${apiPrefix}/category-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: childCategory.id,
        languageId: viLangId,
        name: `Danh muc con ${runId}`,
        description: 'Mo ta con tieng Viet',
      })
      .expect(201)

    await request(app.getHttpServer())
      .get(`${apiPrefix}/category-translations/${rootViId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    await request(app.getHttpServer())
      .put(`${apiPrefix}/category-translations/${rootViId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        categoryId: rootCategory.id,
        languageId: viLangId,
        name: `Danh muc goc Cap Nhat ${runId}`,
        description: 'Mo ta da cap nhat',
      })
      .expect(200)

    // @IsPublic() GET /categories (root level) with Accept-Language: vi
    const listRootsViRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/categories`)
      .set('Accept-Language', viLangId)
      .expect(200)

    const listRootsVi = (listRootsViRes.body as Envelope<CategoriesListPayload>).data
    expect(listRootsVi.totalItems).toBe(listRootsVi.data.length)
    const matchedRoot = listRootsVi.data.find((c) => c.id === rootCategory.id)
    expect(matchedRoot).toBeDefined()
    expect(matchedRoot?.categoryTranslations).toHaveLength(1)
    expect(matchedRoot?.categoryTranslations?.[0].languageId).toBe(viLangId)
    expect(matchedRoot?.categoryTranslations?.[0].name).toBe(`Danh muc goc Cap Nhat ${runId}`)
    expect(listRootsVi.data.some((c) => c.id === childCategory.id)).toBe(false)

    // @IsPublic() GET /categories?parentCategoryId=<rootId>&lang=vi returns direct children only
    const listChildrenRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/categories?parentCategoryId=${rootCategory.id}&lang=${viLangId}`)
      .expect(200)

    const listChildren = (listChildrenRes.body as Envelope<CategoriesListPayload>).data
    expect(listChildren.totalItems).toBe(1)
    expect(listChildren.data[0].id).toBe(childCategory.id)
    expect(listChildren.data[0].categoryTranslations).toHaveLength(1)
    expect(listChildren.data[0].categoryTranslations?.[0].languageId).toBe(viLangId)

    // @IsPublic() GET /categories/:categoryId with ?lang=en and ?lang=all
    const detailEnRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/categories/${rootCategory.id}?lang=${enLangId}`)
      .expect(200)
    const detailEn = (detailEnRes.body as Envelope<CategoryPayload>).data
    expect(detailEn.categoryTranslations).toHaveLength(1)
    expect(detailEn.categoryTranslations?.[0].languageId).toBe(enLangId)

    const detailAllRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/categories/${rootCategory.id}?lang=all`)
      .expect(200)
    const detailAll = (detailAllRes.body as Envelope<CategoryPayload>).data
    expect(detailAll.categoryTranslations).toHaveLength(2)
  })

  it('Case 2: enforces RBAC 403 for CLIENT and blocks level-3, self-parent, and parent-with-children demotion (422)', async () => {
    // RBAC 403 on all protected endpoints
    await request(app.getHttpServer())
      .post(`${apiPrefix}/categories`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ name: 'Forbidden Cat' })
      .expect(403)

    await request(app.getHttpServer())
      .put(`${apiPrefix}/categories/1`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ name: 'Forbidden Update' })
      .expect(403)

    await request(app.getHttpServer())
      .delete(`${apiPrefix}/categories/1`)
      .set('Authorization', `Bearer ${clientToken}`)
      .expect(403)

    await request(app.getHttpServer())
      .get(`${apiPrefix}/category-translations/1`)
      .set('Authorization', `Bearer ${clientToken}`)
      .expect(403)

    await request(app.getHttpServer())
      .post(`${apiPrefix}/category-translations`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ categoryId: 1, languageId: viLangId, name: 'Forbidden', description: 'Forbidden' })
      .expect(403)

    await request(app.getHttpServer())
      .put(`${apiPrefix}/category-translations/1`)
      .set('Authorization', `Bearer ${clientToken}`)
      .send({ categoryId: 1, languageId: viLangId, name: 'Forbidden', description: 'Forbidden' })
      .expect(403)

    await request(app.getHttpServer())
      .delete(`${apiPrefix}/category-translations/1`)
      .set('Authorization', `Bearer ${clientToken}`)
      .expect(403)

    // Setup 2 roots + 1 child under rootA
    const rootARes = await request(app.getHttpServer())
      .post(`${apiPrefix}/categories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `RootA ${runId}` })
      .expect(201)
    const rootAId = (rootARes.body as Envelope<CategoryPayload>).data.id
    createdCategoryIds.push(rootAId)

    const rootBRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/categories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `RootB ${runId}` })
      .expect(201)
    const rootBId = (rootBRes.body as Envelope<CategoryPayload>).data.id
    createdCategoryIds.push(rootBId)

    const childARes = await request(app.getHttpServer())
      .post(`${apiPrefix}/categories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `ChildA ${runId}`, parentCategoryId: rootAId })
      .expect(201)
    const childAId = (childARes.body as Envelope<CategoryPayload>).data.id
    createdCategoryIds.push(childAId)

    // Block level 3 on POST
    const level3PostRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/categories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `GrandChild ${runId}`, parentCategoryId: childAId })
      .expect(422)
    expect((level3PostRes.body as ErrorBody).message).toEqual(
      expect.arrayContaining([expect.objectContaining({ message: 'Error.MaxCategoryDepthExceeded' })]),
    )

    // Block self-parent on PUT
    const selfParentRes = await request(app.getHttpServer())
      .put(`${apiPrefix}/categories/${rootBId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Self ${runId}`, parentCategoryId: rootBId })
      .expect(422)
    expect((selfParentRes.body as ErrorBody).message).toEqual(
      expect.arrayContaining([expect.objectContaining({ message: 'Error.CategoryCannotBeItsOwnParent' })]),
    )

    // Block demoting rootA (which has active childA) under rootB
    const demoteParentRes = await request(app.getHttpServer())
      .put(`${apiPrefix}/categories/${rootAId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `RootA Demoted ${runId}`, parentCategoryId: rootBId })
      .expect(422)
    expect((demoteParentRes.body as ErrorBody).message).toEqual(
      expect.arrayContaining([expect.objectContaining({ message: 'Error.CategoryHasChildrenCannotHaveParent' })]),
    )

    // Block moving rootB under level-2 childA
    const level3PutRes = await request(app.getHttpServer())
      .put(`${apiPrefix}/categories/${rootBId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `RootB Under Child ${runId}`, parentCategoryId: childAId })
      .expect(422)
    expect((level3PutRes.body as ErrorBody).message).toEqual(
      expect.arrayContaining([expect.objectContaining({ message: 'Error.MaxCategoryDepthExceeded' })]),
    )
  })

  it('Case 3: handles soft-delete FK traps (404), P2002 + recreate (201), 3-tier cascade delete, and orphan translation read guard (404)', async () => {
    const rootRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/categories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Root Case3 ${runId}` })
      .expect(201)
    const rootId = (rootRes.body as Envelope<CategoryPayload>).data.id
    createdCategoryIds.push(rootId)

    const childRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/categories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Child Case3 ${runId}`, parentCategoryId: rootId })
      .expect(201)
    const childId = (childRes.body as Envelope<CategoryPayload>).data.id
    createdCategoryIds.push(childId)

    const rootTransRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/category-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId: rootId, languageId: viLangId, name: 'Root Vi', description: 'Root desc' })
      .expect(201)
    const rootTransId = (rootTransRes.body as Envelope<CategoryTranslationPayload>).data.id

    // Duplicate active (categoryId, languageId) -> P2002 -> 422
    const dupRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/category-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId: rootId, languageId: viLangId, name: 'Duplicate', description: 'Duplicate' })
      .expect(422)
    expect((dupRes.body as ErrorBody).message).toEqual(
      expect.arrayContaining([expect.objectContaining({ message: 'Error.CategoryTranslationAlreadyExists' })]),
    )

    // Soft-delete translation then recreate same (categoryId, languageId) -> 201
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/category-translations/${rootTransId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    const recreatedRootTransRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/category-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId: rootId, languageId: viLangId, name: 'Root Vi Recreated', description: 'Root desc 2' })
      .expect(201)
    const recreatedRootTransId = (recreatedRootTransRes.body as Envelope<CategoryTranslationPayload>).data.id

    const childTransRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/category-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId: childId, languageId: viLangId, name: 'Child Vi', description: 'Child desc' })
      .expect(201)
    const childTransId = (childTransRes.body as Envelope<CategoryTranslationPayload>).data.id

    // Soft-deleted language trap -> 404
    await request(app.getHttpServer())
      .post(`${apiPrefix}/category-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId: rootId, languageId: deletedLangId, name: 'Deleted Lang', description: 'Desc' })
      .expect(404)

    // Cascade soft-delete Root -> Child -> Root & Child Translations
    await request(app.getHttpServer())
      .delete(`${apiPrefix}/categories/${rootId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200)

    const [dbRoot, dbChild, dbRootTrans, dbChildTrans] = await Promise.all([
      prismaService.category.findUnique({ where: { id: rootId } }),
      prismaService.category.findUnique({ where: { id: childId } }),
      prismaService.categoryTranslation.findUnique({ where: { id: recreatedRootTransId } }),
      prismaService.categoryTranslation.findUnique({ where: { id: childTransId } }),
    ])

    expect(dbRoot?.deletedAt).not.toBeNull()
    expect(dbRoot?.deletedById).toBe(adminUserId)
    expect(dbChild?.deletedAt).not.toBeNull()
    expect(dbChild?.deletedById).toBe(adminUserId)
    expect(dbRootTrans?.deletedAt).not.toBeNull()
    expect(dbRootTrans?.deletedById).toBe(adminUserId)
    expect(dbChildTrans?.deletedAt).not.toBeNull()
    expect(dbChildTrans?.deletedById).toBe(adminUserId)

    await request(app.getHttpServer()).get(`${apiPrefix}/categories/${rootId}`).expect(404)
    await request(app.getHttpServer()).get(`${apiPrefix}/categories/${childId}`).expect(404)
    const deletedRootChildrenRes = await request(app.getHttpServer())
      .get(`${apiPrefix}/categories?parentCategoryId=${rootId}`)
      .expect(200)
    expect((deletedRootChildrenRes.body as Envelope<CategoriesListPayload>).data).toEqual({
      data: [],
      totalItems: 0,
    })
    await request(app.getHttpServer())
      .get(`${apiPrefix}/category-translations/${recreatedRootTransId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404)
    await request(app.getHttpServer())
      .get(`${apiPrefix}/category-translations/${childTransId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404)

    // Pointing new child or translation to soft-deleted category -> 404
    await request(app.getHttpServer())
      .post(`${apiPrefix}/categories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Child Of Deleted ${runId}`, parentCategoryId: rootId })
      .expect(404)

    await request(app.getHttpServer())
      .post(`${apiPrefix}/category-translations`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ categoryId: rootId, languageId: enLangId, name: 'Orphan Trans', description: 'Orphan' })
      .expect(404)

    // Independent guard check: GET /category-translations/:id returns 404 when parent Category is soft-deleted even if translation.deletedAt is null
    const orphanCat = await prismaService.category.create({
      data: { name: `Orphan Cat ${runId}`, createdById: adminUserId, updatedById: adminUserId },
    })
    createdCategoryIds.push(orphanCat.id)
    const orphanTrans = await prismaService.categoryTranslation.create({
      data: {
        categoryId: orphanCat.id,
        languageId: viLangId,
        name: 'Still Active Trans',
        description: 'Desc',
        createdById: adminUserId,
        updatedById: adminUserId,
      },
    })
    await prismaService.category.update({
      where: { id: orphanCat.id },
      data: { deletedAt: new Date(), deletedById: adminUserId },
    })

    await request(app.getHttpServer())
      .get(`${apiPrefix}/category-translations/${orphanTrans.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404)
  })

  it('Case 4 (Break-it): handles 5 concurrent POST /category-translations with exactly 1 created (201) and 4 rejected (422)', async () => {
    const catRes = await request(app.getHttpServer())
      .post(`${apiPrefix}/categories`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: `Cat Case4 ${runId}` })
      .expect(201)

    const categoryId = (catRes.body as Envelope<CategoryPayload>).data.id
    createdCategoryIds.push(categoryId)

    const requests = Array.from({ length: 5 }, (_, idx) =>
      request(app.getHttpServer())
        .post(`${apiPrefix}/category-translations`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          categoryId,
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

    const activeCount = await prismaService.categoryTranslation.count({
      where: { categoryId, languageId: viLangId, deletedAt: null },
    })
    expect(activeCount).toBe(1)
  })
})
