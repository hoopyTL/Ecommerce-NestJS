import { SetMetadata } from '@nestjs/common'
import { IS_PUBLIC_KEY } from 'src/shared/constants/auth.constant'

export const IsPublic = () => SetMetadata(IS_PUBLIC_KEY, true)
