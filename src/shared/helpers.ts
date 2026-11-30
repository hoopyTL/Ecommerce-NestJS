import { Prisma } from '@prisma/client'
import { randomInt, randomUUID } from 'crypto'
import * as path from 'path'

export const generateOTP = (): string => {
  return String(randomInt(100000, 999999))
}

export const generateRandomFilename = (filename: string): string => {
  const ext = path.extname(filename).toLowerCase()
  return `${randomUUID()}${ext}`
}

export const isUniqueConstraintPrismaError = (error: unknown): error is Prisma.PrismaClientKnownRequestError => {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'
}

export const isNotFoundPrismaError = (error: unknown): error is Prisma.PrismaClientKnownRequestError => {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025'
}

export const isForeignKeyConstraintPrismaError = (error: unknown): error is Prisma.PrismaClientKnownRequestError => {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003'
}
