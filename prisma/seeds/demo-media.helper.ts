import * as fs from 'fs'
import * as mime from 'mime-types'
import * as path from 'path'
import { envConfig } from 'src/shared/config/env.config'
import { UPLOAD_DIR } from 'src/shared/constants/media.constant'
import { S3Service } from 'src/shared/services/s3.service'

export const DEMO_ASSETS_DIR = path.resolve(__dirname, 'demo-assets')
export const DEMO_S3_KEY_PREFIX = 'images/demo'

export interface DemoMediaStorage {
  isConfigured(): boolean
  objectExists(key: string): Promise<boolean>
  uploadFile(payload: { key: string; body: Buffer; contentType: string }): Promise<string>
  buildPublicUrl(key: string): string
}

export interface DemoMediaSyncOptions {
  assetsDir?: string
  s3Service?: DemoMediaStorage
  allowLocalFallback?: boolean
  nodeEnv?: string
  prefixStaticEndpoint?: string
  uploadDir?: string
  concurrency?: number
}

export interface DemoMediaSyncResult {
  mode: 's3' | 'local'
  urlsByAssetPath: Map<string, string>
  uploadedCount: number
  skippedExistingCount: number
}

export function normalizeAssetRelPath(relPath: string): string {
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '')
  if (!normalized || normalized.includes('..')) {
    throw new Error(`Invalid demo asset relative path: "${relPath}"`)
  }
  return normalized
}

export function buildDemoS3Key(relPath: string): string {
  return `${DEMO_S3_KEY_PREFIX}/${normalizeAssetRelPath(relPath)}`
}

export function buildDemoLocalFilename(relPath: string): string {
  const safe = normalizeAssetRelPath(relPath).replace(/\//g, '-')
  return `demo-${safe}`
}

async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0

  async function runWorker(): Promise<void> {
    while (cursor < items.length) {
      const current = cursor
      cursor += 1
      results[current] = await worker(items[current])
    }
  }

  const workerCount = Math.max(1, Math.min(concurrency, items.length))
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()))
  return results
}

export async function syncDemoMediaAssets(
  assetPaths: Iterable<string>,
  options: DemoMediaSyncOptions = {},
): Promise<DemoMediaSyncResult> {
  const assetsDir = options.assetsDir ?? DEMO_ASSETS_DIR
  const s3Service = options.s3Service ?? new S3Service()
  const allowLocalFallback = options.allowLocalFallback ?? false
  const nodeEnv = (options.nodeEnv ?? envConfig.NODE_ENV).trim().toLowerCase()
  const prefixStaticEndpoint = (options.prefixStaticEndpoint ?? envConfig.PREFIX_STATIC_ENDPOINT).replace(/\/+$/, '')
  const uploadDir = options.uploadDir ?? UPLOAD_DIR
  const concurrency = options.concurrency ?? 4

  const uniquePaths = Array.from(new Set(Array.from(assetPaths, (p) => normalizeAssetRelPath(p))))
  const urlsByAssetPath = new Map<string, string>()

  if (s3Service.isConfigured()) {
    let uploadedCount = 0
    let skippedExistingCount = 0

    await mapWithConcurrency(uniquePaths, concurrency, async (relPath) => {
      const s3Key = buildDemoS3Key(relPath)
      const exists = await s3Service.objectExists(s3Key)
      if (exists) {
        urlsByAssetPath.set(relPath, s3Service.buildPublicUrl(s3Key))
        skippedExistingCount += 1
        return
      }

      const diskPath = path.resolve(assetsDir, relPath)
      const body = await fs.promises.readFile(diskPath)
      const contentType = mime.lookup(diskPath) || 'application/octet-stream'
      const url = await s3Service.uploadFile({
        key: s3Key,
        body,
        contentType,
      })
      urlsByAssetPath.set(relPath, url)
      uploadedCount += 1
    })

    return {
      mode: 's3',
      urlsByAssetPath,
      uploadedCount,
      skippedExistingCount,
    }
  }

  if (!allowLocalFallback) {
    throw new Error(
      'AWS S3 is not configured (S3_BUCKET_NAME, S3_REGION, S3_ACCESS_KEY, S3_SECRET_KEY). Configure S3 credentials or pass --allow-local-fallback in non-production environments.',
    )
  }

  if (nodeEnv === 'production') {
    throw new Error('Refusing to use --allow-local-fallback for demo seed in production environment')
  }

  await fs.promises.mkdir(uploadDir, { recursive: true })
  let uploadedCount = 0
  let skippedExistingCount = 0

  await mapWithConcurrency(uniquePaths, concurrency, async (relPath) => {
    const srcPath = path.resolve(assetsDir, relPath)
    const filename = buildDemoLocalFilename(relPath)
    const destPath = path.join(uploadDir, filename)

    try {
      await fs.promises.access(destPath, fs.constants.R_OK)
      skippedExistingCount += 1
    } catch {
      await fs.promises.copyFile(srcPath, destPath)
      uploadedCount += 1
    }

    urlsByAssetPath.set(relPath, `${prefixStaticEndpoint}/${filename}`)
  })

  return {
    mode: 'local',
    urlsByAssetPath,
    uploadedCount,
    skippedExistingCount,
  }
}
