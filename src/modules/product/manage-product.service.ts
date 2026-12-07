import { Injectable } from '@nestjs/common'
import { SharedRoleRepository } from 'src/shared/repositories/shared-role.repo'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { GetManageProductsQueryType, GetProductDetailResType, GetProductsResType } from './product.model'
import { ProductRepo } from './product.repo'
import { ForbiddenAccessException, NotFoundRecordException } from 'src/shared/error'

@Injectable()
export class ManageProductService {
  constructor(
    private readonly productRepo: ProductRepo,
    private readonly sharedUserRepository: SharedUserRepository,
    private readonly sharedRoleRepository: SharedRoleRepository,
  ) {}

  private async isAdmin(actorUserId: number): Promise<boolean> {
    const [user, adminRoleId] = await Promise.all([
      this.sharedUserRepository.findUnique({ id: actorUserId }),
      this.sharedRoleRepository.getAdminRoleId(),
    ])
    if (!user) {
      throw ForbiddenAccessException
    }
    return user.roleId === adminRoleId
  }

  private async validateOwnership(ownerId: number, actorUserId: number): Promise<void> {
    if (ownerId === actorUserId) {
      return
    }
    if (!(await this.isAdmin(actorUserId))) {
      throw ForbiddenAccessException
    }
  }

  async list(params: {
    query: GetManageProductsQueryType
    actorUserId: number
    languageId: string
  }): Promise<GetProductsResType> {
    const { query, actorUserId, languageId } = params
    const isAdmin = await this.isAdmin(actorUserId)

    if (!isAdmin && query.createdById !== undefined && query.createdById !== actorUserId) {
      throw ForbiddenAccessException
    }

    const createdById = isAdmin ? query.createdById : actorUserId
    return this.productRepo.list({ ...query, createdById, languageId })
  }

  async getDetail(params: {
    productId: number
    actorUserId: number
    languageId: string
  }): Promise<GetProductDetailResType> {
    const product = await this.productRepo.findDetailById({
      id: params.productId,
      languageId: params.languageId,
      isPublicOnly: false,
    })
    if (!product) {
      throw NotFoundRecordException
    }
    await this.validateOwnership(product.createdById, params.actorUserId)
    return product
  }
}
