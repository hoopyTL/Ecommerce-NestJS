import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { ServiceUnavailableException } from '@nestjs/common'
import { envConfig } from '../config/env.config'
import { S3Service } from './s3.service'

describe('S3Service', () => {
  const originalEnv = {
    S3_BUCKET_NAME: envConfig.S3_BUCKET_NAME,
    S3_REGION: envConfig.S3_REGION,
    S3_ACCESS_KEY: envConfig.S3_ACCESS_KEY,
    S3_SECRET_KEY: envConfig.S3_SECRET_KEY,
  }

  afterEach(() => {
    envConfig.S3_BUCKET_NAME = originalEnv.S3_BUCKET_NAME
    envConfig.S3_REGION = originalEnv.S3_REGION
    envConfig.S3_ACCESS_KEY = originalEnv.S3_ACCESS_KEY
    envConfig.S3_SECRET_KEY = originalEnv.S3_SECRET_KEY
    jest.restoreAllMocks()
  })

  it('reports unconfigured and throws 503 when S3 credentials are missing', async () => {
    envConfig.S3_BUCKET_NAME = ''
    envConfig.S3_REGION = ''
    envConfig.S3_ACCESS_KEY = ''
    envConfig.S3_SECRET_KEY = ''

    const service = new S3Service()
    expect(service.isConfigured()).toBe(false)
    await expect(service.objectExists('images/demo/products/iphone-16-pro.webp')).rejects.toThrow(
      ServiceUnavailableException,
    )
    await expect(
      service.uploadFile({
        key: 'images/demo/products/iphone-16-pro.webp',
        body: Buffer.from('test'),
        contentType: 'image/webp',
      }),
    ).rejects.toThrow(ServiceUnavailableException)
  })

  it('builds canonical public S3 URL and resolves objectExists true/false/error accurately', async () => {
    envConfig.S3_BUCKET_NAME = 'demo-bucket'
    envConfig.S3_REGION = 'ap-southeast-1'
    envConfig.S3_ACCESS_KEY = 'AKIA_TEST'
    envConfig.S3_SECRET_KEY = 'SECRET_TEST'

    const service = new S3Service()
    expect(service.isConfigured()).toBe(true)
    expect(service.buildPublicUrl('images/demo/brands/apple.webp')).toBe(
      'https://demo-bucket.s3.ap-southeast-1.amazonaws.com/images/demo/brands/apple.webp',
    )

    const sendSpy = jest.spyOn(S3Client.prototype, 'send') as unknown as jest.Mock<Promise<unknown>, [unknown]>

    sendSpy.mockResolvedValueOnce({})
    await expect(service.objectExists('images/demo/brands/apple.webp')).resolves.toBe(true)
    expect(sendSpy).toHaveBeenCalledWith(expect.any(HeadObjectCommand))

    sendSpy.mockRejectedValueOnce(
      Object.assign(new Error('NotFound'), { $metadata: { httpStatusCode: 404 }, name: 'NotFound' }),
    )
    await expect(service.objectExists('images/demo/brands/missing.webp')).resolves.toBe(false)

    sendSpy.mockRejectedValueOnce(Object.assign(new Error('NoSuchKey'), { name: 'NoSuchKey' }))
    await expect(service.objectExists('images/demo/brands/missing-2.webp')).resolves.toBe(false)

    const accessDeniedError = Object.assign(new Error('AccessDenied'), {
      name: 'AccessDenied',
      $metadata: { httpStatusCode: 403 },
    })
    sendSpy.mockRejectedValueOnce(accessDeniedError)
    await expect(service.objectExists('images/demo/brands/forbidden.webp')).rejects.toThrow('AccessDenied')
  })
})
