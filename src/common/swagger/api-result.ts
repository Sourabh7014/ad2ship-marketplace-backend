import { applyDecorators, RequestMethod, Type } from '@nestjs/common';
import { HTTP_CODE_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import {
  ApiBody,
  ApiConsumes,
  ApiExtraModels,
  ApiOkResponse,
  ApiResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import type {
  SchemaObject,
  ReferenceObject,
} from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { ERRORS, ErrorCode, errorText } from '@/common/messages/catalog';

type Schema = SchemaObject | ReferenceObject;
type Model = Type<unknown>;
type ResultOptions = {
  description?: string;
  list?: boolean;
  /** Wrap the result under data[key]. */
  key?: string;
  /** withPagination() wraps the array under data[page] and adds meta and link. */
  page?: string;
  /** pagedObject(): data is the resource itself, with meta and link. */
  paged?: boolean;
  token?: true | 'loginOnly';
  extra?: Record<string, Schema>;
};

function object(properties: Record<string, Schema>): SchemaObject {
  return { type: 'object', properties, required: Object.keys(properties) };
}

const integer = { type: 'integer' };
const flag = { type: 'boolean' };
const paging = {
  meta: object({
    total_pages: integer,
    current_page: integer,
    total_items: integer,
    per_page: integer,
  }),
  link: object({ next: flag, prev: flag }),
};

/**
 * Describe the actual resource inside TransformInterceptor's success envelope.
 * Place above @Get/@Post and @HttpCode so the HTTP status is already available.
 */
export function ApiResult(
  model: Model | Model[] | null,
  options: ResultOptions = {},
): MethodDecorator {
  const models = model === null ? [] : Array.isArray(model) ? model : [model];
  const refs = models.map((type) =>
    type === String ? { type: 'string' } : { $ref: getSchemaPath(type) },
  );
  let data: Schema =
    model === null
      ? { type: 'object', nullable: true, enum: [null], example: null }
      : refs.length === 1
        ? refs[0]
        : { anyOf: refs };
  if (options.list || options.page) data = { type: 'array', items: data };
  const key = options.page ?? options.key;
  if (key) data = object({ [key]: data, ...options.extra });
  return (target, name, descriptor) => {
    const handler = descriptor.value!;
    const post =
      Reflect.getMetadata(METHOD_METADATA, handler) === RequestMethod.POST;
    const status: number =
      Reflect.getMetadata(HTTP_CODE_METADATA, handler) ?? (post ? 201 : 200);
    const schema = object({
      status: { type: 'boolean', enum: [true] },
      statusCode: { type: 'integer', enum: [status] },
      message: { type: 'string' },
      data,
      ...(options.page || options.paged ? paging : {}),
    });
    if (options.token) {
      schema.properties!.auth_token = {
        type: 'string',
        description: 'Bearer token returned on login or renewal.',
      };
      if (options.token === true) schema.required!.push('auth_token');
    }
    applyDecorators(
      ApiExtraModels(...models.filter((type) => type !== String)),
      ApiResponse({
        status,
        description:
          options.description ?? (status === 201 ? 'Created' : 'Success'),
        schema,
      }),
    )(target, name, descriptor);
  };
}

/** Values for the numbers in a message, so the examples read like real answers. */
const SAMPLE_PARAMS = {
  available: 2,
  max: 10,
  amount: '499.00',
  status: 'delivered',
  code: 'WELCOME100',
  used: 25,
  groups: 21,
  expected: 22,
};

/** The error codes a route answers with, grouped by HTTP status, each with an example. */
export function ApiErrors(...codes: ErrorCode[]) {
  const statuses = [...new Set(codes.map((c) => ERRORS[c].status))].sort();
  return applyDecorators(
    ...statuses.map((status) => {
      const own = codes.filter((c) => ERRORS[c].status === status);
      return ApiResponse({
        status,
        description: own
          .map((c) => `**${c}** - ${errorText(c, SAMPLE_PARAMS)}`)
          .join('\n\n'),
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/ApiError' },
            examples: Object.fromEntries(
              own.map((code) => [
                code,
                {
                  value: {
                    status: false,
                    statusCode: status,
                    code,
                    message: errorText(code, SAMPLE_PARAMS),
                    data: null,
                    timestamp: '2026-12-16T06:30:00.000Z',
                  },
                },
              ]),
            ),
          },
        },
      });
    }),
  );
}

/** Multipart without files is also accepted by handlers with NoFilesInterceptor. */
export const ApiForm = () =>
  ApiConsumes('application/json', 'multipart/form-data');

export const ApiFileUpload = (allowPdf = false) =>
  applyDecorators(
    ApiConsumes('multipart/form-data'),
    ApiBody({
      required: true,
      schema: object({
        file: {
          type: 'string',
          format: 'binary',
          description:
            'One file up to 5 MB. ' +
            (allowPdf ? 'PDF, JPG, PNG or WEBP.' : 'JPG, PNG or WEBP.'),
        },
      }),
    }),
  );

export const ApiFileResponse = (allowPdf = false) =>
  ApiOkResponse({
    description: 'Binary file streamed directly in the response body.',
    content: Object.fromEntries(
      [
        'image/jpeg',
        'image/png',
        'image/webp',
        ...(allowPdf ? ['application/pdf'] : []),
      ].map((mime) => [mime, { schema: { type: 'string', format: 'binary' } }]),
    ),
  });
