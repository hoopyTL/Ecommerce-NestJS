import { createZodDto } from 'nestjs-zod'
import { MessageResSchema } from '../models/res.model'

export class MessageResDTO extends createZodDto(MessageResSchema) {}
