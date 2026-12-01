import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { SUCCESS, StaticSuccessKey } from '@/common/messages/catalog';
import { SUCCESS_MESSAGE_KEY } from '@/common/messages/app-error';

type Payload = Record<string, unknown>;

/**
 * Every success leaves the API in one shape: { status: true, statusCode, message, data, meta?, auth_token? }.
 * statusCode mirrors the HTTP status (errors carry it too), so clients can read it from the body.
 * Message priority: the handler's own `message` → the route's @SuccessMessage → a neutral default.
 */
@Injectable()
export class TransformInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const key = this.reflector.get<StaticSuccessKey | undefined>(
      SUCCESS_MESSAGE_KEY,
      context.getHandler(),
    );
    const routeMessage: string = key ? SUCCESS[key] : SUCCESS.DEFAULT;

    return next.handle().pipe(
      map((res: unknown) => {
        // Files (e.g. KYC documents for admins) are streamed as-is.
        if (res instanceof StreamableFile) return res;

        const statusCode: number =
          context.switchToHttp().getResponse<{ statusCode?: number }>()
            ?.statusCode ?? 200;

        if (res && typeof res === 'object' && !Array.isArray(res)) {
          const body = res as Payload;
          const message =
            typeof body.message === 'string' && body.message
              ? body.message
              : routeMessage;

          // Already in the final shape (e.g. login / register with auth_token).
          if (typeof body.status === 'boolean' && 'data' in body)
            return { ...body, statusCode, message };

          if ('data' in body || 'message' in body || 'auth_token' in body) {
            const rest: Payload = { ...body };
            delete rest.data;
            delete rest.message;
            delete rest.auth_token;
            delete rest.meta;
            return {
              status: true,
              statusCode,
              message,
              data: body.data !== undefined ? body.data : rest,
              ...(body.auth_token ? { auth_token: body.auth_token } : {}),
              ...(body.meta ? { meta: body.meta } : {}),
            };
          }
        }

        return {
          status: true,
          statusCode,
          message: routeMessage,
          data: res ?? null,
        };
      }),
    );
  }
}
