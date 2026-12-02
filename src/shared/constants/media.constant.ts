import * as path from 'path'

export const UPLOAD_DIR = path.resolve('upload')
export const MAX_FILE_SIZE = 5 * 1024 * 1024 // 5MB
export const MAX_UPLOAD_FILES = 5

export const ALLOWED_IMAGE_MIME_TYPES = new Set<string>(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])

export const ALLOWED_IMAGE_EXTENSIONS = new Set<string>(['.jpg', '.jpeg', '.png', '.webp', '.gif'])
