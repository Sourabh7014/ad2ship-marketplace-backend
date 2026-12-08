import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { AppError, FieldError } from '@/common/messages/app-error';

/** What the response is built from: an AppError, or an error thrown by ResponseBuilder.error(). */
interface ApiError {
  code: string;
  message: string;
  errors?: FieldError[];
  details?: Record<string, unknown>;
  getStatus(): number;
}

/** Codes for ResponseBuilder errors, which carry only an HTTP status. */
const STATUS_ERROR_CODE: Record<number, string> = {
  400: 'REQUEST_FAILED',
  401: 'AUTH_REQUIRED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'VALIDATION_FAILED',
  429: 'TOO_MANY_REQUESTS',
};

/** ResponseBuilder.validationError() sends { field: message }; the API sends [{ field, message }]. */
function toFieldErrors(errors: unknown): FieldError[] | undefined {
  if (Array.isArray(errors)) return errors as FieldError[];
  if (!errors || typeof errors !== 'object') return undefined;
  const list = Object.entries(errors).map(([field, value]) => ({
    field,
    message: Array.isArray(value) ? value.join(' ') : String(value),
  }));
  return list.length ? list : undefined;
}

/** Column names that can collide on a unique index → words a person understands. */
const DUPLICATE_FIELD_LABEL: Record<string, string> = {
  email: 'email address',
  phone: 'mobile number',
  pan: 'PAN',
  gstin: 'GSTIN',
  enrolment_id: 'GST enrolment ID',
  enrolmentId: 'GST enrolment ID',
  slug: 'store link',
  code: 'code',
  invoice_number: 'invoice number',
  invoiceNumber: 'invoice number',
  seller_sku: 'seller SKU',
  sellerSku: 'seller SKU',
  variant_code: 'SKU code',
  variantCode: 'SKU code',
};

function duplicateFieldLabel(target: unknown): string {
  const names = Array.isArray(target)
    ? target.map(String)
    : typeof target === 'string'
      ? [target]
      : [];
  for (const name of names) {
    const hit = Object.keys(DUPLICATE_FIELD_LABEL).find(
      (key) =>
        name === key ||
        name.includes(`_${key}_`) ||
        name.endsWith(`_${key}_key`),
    );
    if (hit) return DUPLICATE_FIELD_LABEL[hit];
  }
  return 'value';
}

const ROUTER_NOT_FOUND = /^Cannot (GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD) /;

/**
 * Every error leaves the API in one shape:
 * { status: false, statusCode, code, message, errors?, details?, requestId?, data: null, timestamp }
 * - `code` is stable — frontends switch on it; `message` is for people.
 * - Library / database errors are translated; internals never reach the client.
 * - 5xx responses get a requestId that matches the server log line.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiError');

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const error: ApiError =
      this.fromResponseBuilder(exception) ??
      this.toAppError(exception, request);
    const statusCode = error.getStatus();

    let requestId: string | undefined;
    if (statusCode >= 500) {
      requestId = randomUUID();
      this.logger.error(
        `[${requestId}] ${request.method} ${request.originalUrl} — ${exception instanceof Error ? exception.stack : String(exception)}`,
      );
    }

    response.status(statusCode).json({
      status: false,
      statusCode,
      code: error.code,
      message: error.message,
      ...(error.errors?.length ? { errors: error.errors } : {}),
      ...(error.details ? { details: error.details } : {}),
      ...(requestId ? { requestId } : {}),
      data: null,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * ResponseBuilder.error() throws HttpException({ status: false, message, …appends }).
   * Its message and status are kept; 5xx still answer with the generic text (internals stay hidden).
   */
  private fromResponseBuilder(exception: unknown): ApiError | null {
    if (!(exception instanceof HttpException) || exception instanceof AppError)
      return null;
    const body = exception.getResponse();
    if (!body || typeof body !== 'object') return null;
    const { status, message, errors, ...details } = body as Record<
      string,
      unknown
    >;
    if (status !== false || typeof message !== 'string') return null;

    const statusCode = exception.getStatus();
    if (statusCode >= 500) return new AppError('INTERNAL_ERROR');
    return {
      code: STATUS_ERROR_CODE[statusCode] ?? 'REQUEST_FAILED',
      message,
      errors: toFieldErrors(errors),
      details: Object.keys(details).length ? details : undefined,
      getStatus: () => statusCode,
    };
  }

  private toAppError(exception: unknown, request: Request): AppError {
    if (exception instanceof AppError) return exception;

    // body-parser (runs before our controllers)
    const parserError = exception as { type?: string } | null;
    if (parserError?.type === 'entity.parse.failed')
      return new AppError('INVALID_REQUEST_BODY');
    if (parserError?.type === 'entity.too.large')
      return new AppError('REQUEST_TOO_LARGE');

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      const text =
        typeof body === 'string'
          ? body
          : (body as { message?: unknown })?.message;
      if (
        status === 404 &&
        typeof text === 'string' &&
        ROUTER_NOT_FOUND.test(text)
      )
        return new AppError('ROUTE_NOT_FOUND');
      // Nest's router turns body-parser's SyntaxError into BadRequestException(err.message) and drops
      // the original error; every JSON.parse message mentions "JSON". URIError = bad %-encoding in the path.
      if (status === 400 && typeof text === 'string' && /JSON/.test(text))
        return new AppError('INVALID_REQUEST_BODY');
      if (
        status === 400 &&
        typeof text === 'string' &&
        (text === 'URI malformed' || text.startsWith('Failed to decode param'))
      )
        return new AppError('INVALID_ID');
      // multer (file uploads)
      if (status === 413) return new AppError('FILE_TOO_LARGE');
      if (status === 400 && text === 'Unexpected field')
        return new AppError('FILE_FIELD_INVALID');
      if (
        status === 400 &&
        typeof text === 'string' &&
        /^Too many (files|parts)$/.test(text)
      )
        return new AppError('FILE_COUNT_EXCEEDED');
      // anything else Nest or a library threw
      if (status === 401) return new AppError('AUTH_REQUIRED');
      if (status === 403) return new AppError('FORBIDDEN');
      if (status === 404) return new AppError('NOT_FOUND');
      if (status === 429) return new AppError('TOO_MANY_REQUESTS');
      if (status >= 500) return new AppError('INTERNAL_ERROR');
      this.logger.warn(
        `Untranslated ${status} on ${request.method} ${request.originalUrl}: ${JSON.stringify(text)}`,
      );
      return new AppError('REQUEST_FAILED');
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002')
        return new AppError('DUPLICATE_VALUE', {
          params: { field: duplicateFieldLabel(exception.meta?.target) },
        });
      if (exception.code === 'P2025') return new AppError('NOT_FOUND');
      if (exception.code === 'P2003')
        return new AppError('RELATED_RECORD_MISSING');
    }

    // A database CHECK rule caught something the API validation missed.
    const rule = /violates check constraint "([^"]+)"/.exec(
      exception instanceof Error ? exception.message : '',
    );
    if (rule) {
      this.logger.warn(
        `DB rule ${rule[1]} rejected ${request.method} ${request.originalUrl}`,
      );
      return new AppError('INVALID_DATA');
    }

    return new AppError('INTERNAL_ERROR');
  }
}
