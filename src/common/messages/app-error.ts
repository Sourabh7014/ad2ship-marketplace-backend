import { HttpException, SetMetadata } from '@nestjs/common';
import {
  ERRORS,
  ErrorCode,
  MessageParams,
  StaticSuccessKey,
  errorText,
} from './catalog';

export interface FieldError {
  field: string;
  message: string;
}

export interface AppErrorOptions {
  /** Values for the message template, e.g. { state: 'Rajasthan' }. */
  params?: MessageParams;
  /** The form field this error belongs to — lets the frontend highlight it. */
  field?: string;
  /** Several field errors at once (validation). */
  errors?: FieldError[];
  /** Extra structured data, e.g. { blockers: [...] }. */
  details?: Record<string, unknown>;
}

/**
 * The only error type services should throw:
 *   throw new AppError('GST_STATE_EXISTS', { params: { state: 'Rajasthan' }, field: 'gstin' })
 * HTTP status and wording come from the catalog, so every endpoint answers the same way.
 */
export class AppError extends HttpException {
  readonly code: ErrorCode;
  readonly errors?: FieldError[];
  readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, options: AppErrorOptions = {}) {
    const message = errorText(code, options.params);
    const errors =
      options.errors ??
      (options.field ? [{ field: options.field, message }] : undefined);
    super(
      { code, message, errors, details: options.details },
      ERRORS[code].status,
    );
    this.code = code;
    this.errors = errors;
    this.details = options.details;
  }
}

export const SUCCESS_MESSAGE_KEY = 'success_message';

/**
 * Success message for a route, used when the handler does not return its own `message`.
 *   @SuccessMessage('KYC_STATUS_LOADED')
 */
export const SuccessMessage = (key: StaticSuccessKey) =>
  SetMetadata(SUCCESS_MESSAGE_KEY, key);
