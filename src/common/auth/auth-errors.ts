import { HttpException } from '@nestjs/common';
import { AppError } from '@/common/messages/app-error';

/**
 * Turns passport-jwt's reason (missing / expired / tampered token) into a clear message.
 * Used by both the seller and the admin JWT guards.
 */
export function authFailure(err: unknown, info: unknown): HttpException {
  if (err instanceof HttpException) return err;
  const reason = info as { name?: string; message?: string } | undefined;
  if (reason?.name === 'TokenExpiredError')
    return new AppError('SESSION_EXPIRED');
  if (reason?.name === 'JsonWebTokenError' || reason?.name === 'NotBeforeError')
    return new AppError('SESSION_INVALID');
  if (err) return new AppError('SESSION_INVALID');
  return new AppError('AUTH_REQUIRED');
}
