import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import * as Sentry from '@sentry/node';
import { errorCodeFor } from '../errors/error-catalog';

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
    let validationErrors: { field: string; errors: string[] }[] | undefined;
    let code: string | undefined;
    // Extra fields a handler attached to the error (e.g. available, attemptsLeft)
    let extra: Record<string, unknown> = {};

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'object') {
        const res = exceptionResponse as any;
        message = res.message || exceptionResponse;
        // Capture the nested errors array produced by ValidationPipe's exceptionFactory
        validationErrors = Array.isArray(res.errors) ? res.errors : undefined;
        // Machine-readable code (e.g. CASH_SESSION_REQUIRED) — the frontend translates it
        if (typeof res.code === 'string') code = res.code;
        const { statusCode: _s, error: _e, message: _m, errors: _er, code: _c, ...rest } = res;
        extra = rest;
      } else {
        message = exceptionResponse;
      }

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

      this.logger.error(
        `Unhandled exception: ${exception.message}`,
        exception.stack,
        `${request.method} ${request.url}`,
      );

      // Capture to Sentry with user/clinic context
      Sentry.withScope((scope) => {
        const user = (request as any).user;
        if (user) {
          scope.setUser({ id: user.id, email: user.email });
          scope.setTag('clinicId', user.clinicId ?? 'none');
          scope.setTag('role', user.role ?? 'unknown');
        }
        scope.setTag('path', `${request.method} ${request.url}`);
        Sentry.captureException(exception);
      });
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

    // Plain-sentence errors get their code from the catalog, so the app and the site can say why
    // in the user's language (apiErrors.codes.<code>), with the sentence's values as params.
    if (!code && status >= 400 && status < 500) {
      const sentence = typeof message === 'string' ? message : Array.isArray(message) && message.length === 1 ? String(message[0]) : null;
      const hit = sentence ? errorCodeFor(sentence) : null;
      if (hit) {
        code = hit.code;
        if (hit.params) extra = { ...hit.params, ...extra };
      }
    }

    const errorResponse = {
      statusCode: status,
      error,
      message,
      ...extra,
      ...(code ? { code } : {}),
      ...(validationErrors ? { errors: validationErrors } : {}),
      timestamp: new Date().toISOString(),
      path: request.url,
    };

    // Suppress expected 401s from session checks (normal auth flow)
    const isExpected401 =
      status === 401 && request.url?.includes('/auth/myProfile');

    if (status >= 400 && status < 500 && !isExpected401) {
      if (validationErrors?.length) {
        // Print each field + its constraint messages on its own line
        const detail = validationErrors
          .map((e: any) => `  • ${e?.field}: ${Array.isArray(e?.errors) ? e.errors.join(', ') : (e?.message ?? JSON.stringify(e))}`)
          .join('\n');
        this.logger.warn(
          `${request.method} ${request.url} ${status} - "${message}"\n${detail}`,
        );
      } else {
        this.logger.warn(
          `${request.method} ${request.url} ${status} - ${JSON.stringify(message)}`,
        );
      }
    } else if (isExpected401) {
      this.logger.debug(
        `${request.method} ${request.url} ${status} - ${JSON.stringify(message)} (expected during session check)`,
      );
    }

    response.status(status).json(errorResponse);
  }
}
