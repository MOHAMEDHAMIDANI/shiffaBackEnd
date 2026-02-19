import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status: number;
    let message: string | object;
    let error: string;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();
      message =
        typeof exceptionResponse === 'object'
          ? (exceptionResponse as any).message || exceptionResponse
          : exceptionResponse;
      error = exception.name;
    } else if (
      exception instanceof Error &&
      typeof (exception as any).statusCode === 'number' &&
      (exception as any).statusCode >= 400 &&
      (exception as any).statusCode < 600
    ) {
      // Handle http-errors instances (e.g. from csrf-csrf, express middleware)
      status = (exception as any).statusCode;
      message = exception.message;
      error = exception.name;
    } else if (exception instanceof Error) {
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      message = 'Internal server error';
      error = exception.name;

      // Log full stack for unexpected errors
      this.logger.error(
        `Unhandled exception: ${exception.message}`,
        exception.stack,
        `${request.method} ${request.url}`,
      );
    } else {
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      message = 'Internal server error';
      error = 'UnknownError';

      this.logger.error(
        `Unknown exception type: ${JSON.stringify(exception)}`,
        undefined,
        `${request.method} ${request.url}`,
      );
    }

    const errorResponse = {
      statusCode: status,
      error,
      message,
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    // Log non-500 errors at warn level, but suppress expected 401s from session checks
    // These are part of normal auth flow when cookies aren't immediately available
    const isExpected401 = 
      status === 401 && 
      (request.url === '/auth/myProfile' || request.url?.includes('/auth/myProfile'));
    
    if (status < 500 && status >= 400 && !isExpected401) {
      this.logger.warn(
        `${request.method} ${request.url} ${status} - ${JSON.stringify(message)}`,
      );
    } else if (isExpected401) {
      // Log expected 401s at debug level instead of warn
      this.logger.debug(
        `${request.method} ${request.url} ${status} - ${JSON.stringify(message)} (expected during session check)`,
      );
    }

    response.status(status).json(errorResponse);
  }
}
