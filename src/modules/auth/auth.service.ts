import { Injectable, UnprocessableEntityException } from '@nestjs/common'
import { SharedUserRepository } from 'src/shared/repositories/shared-user.repo'
import { HashingService } from 'src/shared/services/hashing.service'
import { RegisterBodyType, RegisterResType } from './auth.model'
import { AuthRepository } from './auth.repo'
import { RolesService } from './roles.service'

@Injectable()
export class AuthService {
  constructor(
    private readonly hashingService: HashingService,
    private readonly sharedUserRepository: SharedUserRepository,
    private readonly authRepository: AuthRepository,
    private readonly rolesService: RolesService,
  ) {}

  async register(body: RegisterBodyType): Promise<RegisterResType> {
    const existingUser = await this.sharedUserRepository.findUnique({ email: body.email })
    if (existingUser) {
      throw new UnprocessableEntityException([{ message: 'Email already exists', path: 'email' }])
    }

    const [clientRoleId, hashedPassword] = await Promise.all([
      this.rolesService.getClientRoleId(),
      this.hashingService.hash(body.password),
    ])

    return this.authRepository.createUser({
      email: body.email,
      name: body.name,
      phoneNumber: body.phoneNumber,
      password: hashedPassword,
      roleId: clientRoleId,
    })
  }
}
