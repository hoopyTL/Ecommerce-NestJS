import { SetMetadata } from '@nestjs/common'
import { SKIP_PERMISSION_KEY } from 'src/shared/constants/auth.constant'

export const SkipPermission = () => SetMetadata(SKIP_PERMISSION_KEY, true)
