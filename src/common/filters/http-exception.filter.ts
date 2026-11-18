import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common'
import { Request, Response } from 'express'
import { ZodSerializationException, ZodValidationException } from 'nestjs-zod'
import { ZodError } from 'zod'

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name)

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp()
    const response = ctx.getResponse<Response>()
    const request = ctx.getRequest<Request>()

    if (exception instanceof ZodValidationException) {
      const zodError = exception.getZodError() as ZodError
      const status = exception.getStatus()
      response.status(status).json({
        statusCode: status,
        message: 'Validation failed',
        errors: zodError.issues.map((err) => ({
          field: err.path.join('.'),
          message: err.message,
        })),
        path: request.url,
        timestamp: new Date().toISOString(),
      })
      return
    }

    if (exception instanceof ZodSerializationException) {
      const zodError = exception.getZodError() as ZodError
      this.logger.error(`ZodSerializationException: ${zodError.message}`)
    }

    const status: number =
      exception instanceof HttpException ? exception.getStatus() : Number(HttpStatus.INTERNAL_SERVER_ERROR)

    const exceptionResponse = exception instanceof HttpException ? exception.getResponse() : 'Internal server error'

    const message =
      typeof exceptionResponse === 'object' && exceptionResponse !== null && 'message' in exceptionResponse
        ? (exceptionResponse as { message: string | string[] }).message
        : exception instanceof Error
          ? exception.message
          : 'Internal server error'

    if (status >= Number(HttpStatus.INTERNAL_SERVER_ERROR)) {
      this.logger.error(
        `${request.method} ${request.url} - ${status}`,
        exception instanceof Error ? exception.stack : String(exception),
      )
    }

    response.status(status).json({
      statusCode: status,
      message,
      path: request.url,
      timestamp: new Date().toISOString(),
    })
  }
}
