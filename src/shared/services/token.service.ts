import { Injectable } from '@nestjs/common'
import { JwtService, JwtSignOptions } from '@nestjs/jwt'
import { randomUUID } from 'crypto'
import { envConfig } from '../config/env.config'

export interface TokenPayload {
  userId: number
  exp: number
  iat: number
}

@Injectable()
export class TokenService {
  constructor(private readonly jwtService: JwtService) {}

  signAccessToken(payload: Omit<TokenPayload, 'exp' | 'iat'>): Promise<string> {
    return this.jwtService.signAsync(
      { ...payload, uuid: randomUUID() },
      {
        secret: envConfig.ACCESS_TOKEN_SECRET,
        expiresIn: envConfig.ACCESS_TOKEN_EXPIRES_IN as JwtSignOptions['expiresIn'],
        algorithm: 'HS256',
      },
    )
  }

  signRefreshToken(payload: Omit<TokenPayload, 'exp' | 'iat'>): Promise<string> {
    return this.jwtService.signAsync(
      { ...payload, uuid: randomUUID() },
      {
        secret: envConfig.REFRESH_TOKEN_SECRET,
        expiresIn: envConfig.REFRESH_TOKEN_EXPIRES_IN as JwtSignOptions['expiresIn'],
        algorithm: 'HS256',
      },
    )
  }

  verifyAccessToken(token: string): Promise<TokenPayload> {
    return this.jwtService.verifyAsync<TokenPayload>(token, {
      secret: envConfig.ACCESS_TOKEN_SECRET,
    })
  }

  verifyRefreshToken(token: string): Promise<TokenPayload> {
    return this.jwtService.verifyAsync<TokenPayload>(token, {
      secret: envConfig.REFRESH_TOKEN_SECRET,
    })
  }
}
