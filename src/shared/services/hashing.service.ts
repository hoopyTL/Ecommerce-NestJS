import { Injectable } from '@nestjs/common'
import { compare, hash } from 'bcrypt'

const SALT_ROUNDS = 10

@Injectable()
export class HashingService {
  hash(value: string): Promise<string> {
    return hash(value, SALT_ROUNDS)
  }

  compare(value: string, hashedValue: string): Promise<boolean> {
    return compare(value, hashedValue)
  }
}
