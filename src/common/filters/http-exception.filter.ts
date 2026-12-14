import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { Request, Response } from 'express'
import { ZodSerializationException, ZodValidationException } from 'nestjs-zod'
import { ZodError } from 'zod'

interface ErrorPayload {
  statusCode: number
  message: string | string[]
  errors?: Array<{ field: string; message: string }>
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name)

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp()
    const response = ctx.getResponse<Response>()
    const request = ctx.getRequest<Request>()

    const payload = this.resolveErrorPayload(exception)

    if (payload.statusCode >= Number(HttpStatus.INTERNAL_SERVER_ERROR)) {
      this.logger.error(
        {
          statusCode: payload.statusCode,
          method: request.method,
          url: request.url,
          err: exception instanceof Error ? exception : new Error(String(exception)),
        },
        `${request.method} ${request.url} - ${payload.statusCode}`,
      )
    }

    response.status(payload.statusCode).json({
      ...payload,
      path: request.url,
      timestamp: new Date().toISOString(),
    })
  }

  private resolveErrorPayload(exception: unknown): ErrorPayload {
    if (exception instanceof ZodValidationException) {
      const zodError = exception.getZodError() as ZodError
      return {
        statusCode: exception.getStatus(),
        message: 'Validation failed',
        errors: zodError.issues.map((err) => ({
          field: err.path.join('.'),
          message: err.message,
        })),
      }
    }

    if (exception instanceof ZodSerializationException) {
      const zodError = exception.getZodError() as ZodError
      this.logger.error(`ZodSerializationException: ${zodError.message}`)
      return {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        message: 'Internal server error',
      }
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return this.resolvePrismaError(exception)
    }

    if (exception instanceof HttpException) {
      return this.resolveHttpException(exception)
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      message: 'Internal server error',
    }
  }

  private resolvePrismaError(exception: Prisma.PrismaClientKnownRequestError): ErrorPayload {
    switch (exception.code) {
      case 'P2002':
        return {
          statusCode: HttpStatus.CONFLICT,
          message: 'Record already exists',
        }
      case 'P2025':
        return {
          statusCode: HttpStatus.NOT_FOUND,
          message: 'Record not found',
        }
      case 'P2003':
        return {
          statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
          message: 'Related record not found',
        }
      default:
        return {
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          message: 'Database error',
        }
    }
  }

  private resolveHttpException(exception: HttpException): ErrorPayload {
    const statusCode = exception.getStatus()
    const exceptionResponse = exception.getResponse()

    const message =
      typeof exceptionResponse === 'object' && exceptionResponse !== null && 'message' in exceptionResponse
        ? (exceptionResponse as { message: string | string[] }).message
        : exception.message

    return { statusCode, message }
  }
}
