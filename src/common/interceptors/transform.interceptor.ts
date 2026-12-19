import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ServerResponse } from 'node:http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { SUCCESS, StaticSuccessKey } from '@/common/messages/catalog';
import { SUCCESS_MESSAGE_KEY } from '@/common/messages/app-error';
import { prepareFileReply } from './file-reply';

type Payload = Record<string, unknown>;

/**
 * Every success leaves the API in one shape:
 *   { status: true, statusCode, message, data, meta?, link?, auth_token? }
 *
 * Controllers return ResponseBuilder output ({ status, message?, data?, meta?, link?, …extra }).
 * This adds `statusCode` (the HTTP status, so clients can read it from the body) and the message:
 * the builder's own `message` → the route's @SuccessMessage → a neutral default.
 * Anything that is not builder output becomes `data`.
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
        // Files (e.g. KYC documents) are streamed as-is.
        if (res instanceof StreamableFile)
          return prepareFileReply(
            res,
            context.switchToHttp().getResponse<ServerResponse>(),
          );

        const statusCode: number =
          context.switchToHttp().getResponse<{ statusCode?: number }>()
            ?.statusCode ?? 200;

        if (
          res &&
          typeof res === 'object' &&
          !Array.isArray(res) &&
          typeof (res as Payload).status === 'boolean'
        ) {
          const extra: Payload = { ...(res as Payload) };
          const { status, message, data } = extra;
          delete extra.status;
          delete extra.message;
          delete extra.data;
          return {
            status,
            statusCode,
            message:
              typeof message === 'string' && message ? message : routeMessage,
            data: data ?? null,
            ...extra,
          };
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
