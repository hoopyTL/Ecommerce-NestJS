import * as path from 'path'
import { ALLOWED_IMAGE_EXTENSIONS, MAX_FILE_SIZE } from 'src/shared/constants/media.constant'
import { z } from 'zod'

export const PresignedUploadFileBodySchema = z
  .object({
    filename: z
      .string()
      .min(1)
      .refine((name) => ALLOWED_IMAGE_EXTENSIONS.has(path.extname(name).toLowerCase()), {
        message: 'Error.InvalidFileType',
      }),
    filesize: z.number().int().positive().max(MAX_FILE_SIZE),
  })
  .strict()

export const PresignedUploadFileResSchema = z.object({
  presignedUrl: z.string().url(),
  url: z.string().url(),
})

export type PresignedUploadFileBodyType = z.infer<typeof PresignedUploadFileBodySchema>
export type PresignedUploadFileResType = z.infer<typeof PresignedUploadFileResSchema>
