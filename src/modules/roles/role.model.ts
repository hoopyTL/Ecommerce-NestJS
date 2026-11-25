import { RolePermissionsSchema, RoleSchema } from 'src/shared/models/shared-role.model'
import { z } from 'zod'

export const GetRolesResSchema = z.object({
  data: z.array(RoleSchema),
  totalItems: z.number(),
  page: z.number(),
  limit: z.number(),
  totalPages: z.number(),
})

export const GetRoleParamsSchema = z
  .object({
    roleId: z.coerce.number().int().positive(),
  })
  .strict()

export const GetRoleDetailResSchema = RolePermissionsSchema

export const CreateRoleBodySchema = RoleSchema.pick({
  name: true,
  description: true,
  isActive: true,
})
  .partial({ description: true, isActive: true })
  .strict()

export const UpdateRoleBodySchema = CreateRoleBodySchema.extend({
  // Gửi đủ danh sách quyền muốn giữ; [] để gỡ hết.
  permissionIds: z.array(z.number().int().positive()),
})

export type GetRolesResType = z.infer<typeof GetRolesResSchema>
export type GetRoleParamsType = z.infer<typeof GetRoleParamsSchema>
export type GetRoleDetailResType = z.infer<typeof GetRoleDetailResSchema>
export type CreateRoleBodyType = z.infer<typeof CreateRoleBodySchema>
export type UpdateRoleBodyType = z.infer<typeof UpdateRoleBodySchema>
