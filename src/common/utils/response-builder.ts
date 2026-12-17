import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Same ResponseBuilder as ad2ship-theme-backend (src/core/utils/response-builder.ts).
 *
 * Controllers return `ResponseBuilder.success(SomeResource.transform(row))` or a
 * builder chain. The global TransformInterceptor then adds `statusCode`, and fills
 * `message` from the route's @SuccessMessage when the builder did not set one.
 *
 * Errors: services keep throwing AppError (stable `code` from the catalog).
 * ResponseBuilder.error() / notFound() / … also work — HttpExceptionFilter keeps
 * their message and status.
 */

export interface PaginationMeta {
  total_pages: number;
  current_page: number;
  total_items: number;
  per_page: number;
}

export interface PaginationLinks {
  next: boolean;
  prev: boolean;
}

export interface ResponseStructure<T = any> {
  status: boolean;
  message?: string;
  data?: T;
  meta?: PaginationMeta;
  link?: PaginationLinks;
  [key: string]: any;
}

/** A service result whose success message depends on what happened, e.g. "PAN card saved." */
export interface MessageResult<T> {
  message: string;
  data: T;
}

export class ResponseBuilder<T = any> {
  private status: boolean;
  private message?: string;
  private httpCode: number;
  private data?: T;
  private meta?: PaginationMeta;
  private link?: PaginationLinks;
  private httpHeaders: Record<string, string> = {};
  private appends: Record<string, any> = {};

  constructor(status = true, httpCode = HttpStatus.OK) {
    this.status = status;
    this.httpCode = httpCode;
  }

  static asSuccess(httpCode: number = HttpStatus.OK): ResponseBuilder {
    return new ResponseBuilder(true, httpCode);
  }

  static asError(
    httpCode: number = HttpStatus.INTERNAL_SERVER_ERROR,
  ): ResponseBuilder {
    return new ResponseBuilder(false, httpCode);
  }

  withMessage(message?: string): this {
    this.message = message;
    return this;
  }

  withHttpHeaders(headers: Record<string, string>): this {
    this.httpHeaders = headers;
    return this;
  }

  with(key: string, value: any): this {
    this.appends[key] = value;
    return this;
  }

  withData(data: T): this {
    this.data = data;
    return this;
  }

  withPagination<TData = T>(
    items: TData[],
    meta: PaginationMeta,
    resourceName: string = 'items',
  ): this {
    this.meta = meta;

    this.link = {
      next: meta.current_page < meta.total_pages,
      prev: meta.current_page > 1,
    };

    if (!this.data) {
      this.data = {} as T;
    }
    (this.data as any)[resourceName] = items;
    return this;
  }

  /** An object that holds one page of a list: its fields stay as they are, with meta and link. */
  static pagedObject<T>(data: T, meta: PaginationMeta) {
    return ResponseBuilder.asSuccess()
      .withData(data)
      .with('meta', meta)
      .with('link', {
        next: meta.current_page < meta.total_pages,
        prev: meta.current_page > 1,
      })
      .build();
  }

  when(condition: boolean, callback: (builder: this) => this): this {
    return condition ? callback(this) : this;
  }

  static success<T>(
    data: T | null,
    message?: string | null,
    httpCode = HttpStatus.OK,
    appends: Record<string, any> = {},
  ) {
    const builder = ResponseBuilder.asSuccess(httpCode);

    if (data) {
      builder.withData(data);
    }

    if (message) {
      builder.withMessage(message);
    }

    for (const [key, value] of Object.entries(appends)) {
      builder.with(key, value);
    }

    return builder.build();
  }

  static error(
    message: string = 'Internal Server Error',
    httpCode = HttpStatus.INTERNAL_SERVER_ERROR,
    appends: Record<string, any> = {},
  ): never {
    const builder = ResponseBuilder.asError(httpCode);

    if (message) {
      builder.withMessage(message);
    }

    for (const [key, value] of Object.entries(appends)) {
      builder.with(key, value);
    }

    throw new HttpException(builder.build(), httpCode);
  }

  static notFound(message = 'Resource not found') {
    return ResponseBuilder.error(message, HttpStatus.NOT_FOUND);
  }

  static unauthorized(message = 'Unauthorized access') {
    return ResponseBuilder.error(message, HttpStatus.UNAUTHORIZED);
  }

  static forbidden(message = 'Access forbidden') {
    return ResponseBuilder.error(message, HttpStatus.FORBIDDEN);
  }

  static validationError(
    message = 'Validation failed',
    errors: Record<string, any> = {},
  ) {
    return ResponseBuilder.error(message, HttpStatus.UNPROCESSABLE_ENTITY, {
      errors,
    });
  }

  build() {
    const response: ResponseStructure<T> = { status: this.status };

    if (this.message) response.message = this.message;
    if (this.data && this.data !== undefined) response.data = this.data;
    if (this.meta) response.meta = this.meta;
    if (this.link) response.link = this.link;

    for (const [key, value] of Object.entries(this.appends)) {
      response[key] = value;
    }

    return response;
  }
}
