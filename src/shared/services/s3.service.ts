import { HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { Injectable, ServiceUnavailableException } from '@nestjs/common'
import { envConfig } from '../config/env.config'

export interface S3UploadFilePayload {
  key: string
  body: Buffer
  contentType: string
}

export interface S3PresignedPutUrlPayload {
  key: string
  contentType: string
  contentLength: number
  expiresIn?: number
}

@Injectable()
export class S3Service {
  private readonly s3: S3Client | null
  private readonly bucketName: string
  private readonly region: string

  constructor() {
    this.bucketName = envConfig.S3_BUCKET_NAME
    this.region = envConfig.S3_REGION

    const hasAllCredentials = Boolean(
      this.bucketName && this.region && envConfig.S3_ACCESS_KEY && envConfig.S3_SECRET_KEY,
    )

    this.s3 = hasAllCredentials
      ? new S3Client({
          region: this.region,
          credentials: {
            accessKeyId: envConfig.S3_ACCESS_KEY,
            secretAccessKey: envConfig.S3_SECRET_KEY,
          },
        })
      : null
  }

  isConfigured(): boolean {
    return this.s3 !== null
  }

  buildPublicUrl(key: string): string {
    return `https://${this.bucketName}.s3.${this.region}.amazonaws.com/${key}`
  }

  async objectExists(key: string): Promise<boolean> {
    if (!this.s3) {
      throw new ServiceUnavailableException('Error.S3NotConfigured')
    }

    try {
      await this.s3.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: key,
        }),
      )
      return true
    } catch (error) {
      const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } }
      if (
        candidate?.$metadata?.httpStatusCode === 404 ||
        candidate?.name === 'NotFound' ||
        candidate?.name === 'NoSuchKey'
      ) {
        return false
      }
      throw error
    }
  }

  async uploadFile({ key, body, contentType }: S3UploadFilePayload): Promise<string> {
    if (!this.s3) {
      throw new ServiceUnavailableException('Error.S3NotConfigured')
    }

    const parallelUploads3 = new Upload({
      client: this.s3,
      params: {
        Bucket: this.bucketName,
        Key: key,
        Body: body,
        ContentType: contentType,
      },
      queueSize: 4,
      partSize: 1024 * 1024 * 5,
      leavePartsOnError: false,
    })

    const result = await parallelUploads3.done()
    return result.Location ?? this.buildPublicUrl(key)
  }

  createPresignedPutUrl({
    key,
    contentType,
    contentLength,
    expiresIn = 60,
  }: S3PresignedPutUrlPayload): Promise<string> {
    if (!this.s3) {
      throw new ServiceUnavailableException('Error.S3NotConfigured')
    }

    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: key,
      ContentType: contentType,
      ContentLength: contentLength,
    })

    return getSignedUrl(this.s3, command, { expiresIn })
  }
}
