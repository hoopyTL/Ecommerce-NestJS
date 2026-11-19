import { randomInt } from 'crypto'

export const generateOTP = (): string => {
  return String(randomInt(100000, 999999))
}
