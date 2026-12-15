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

type Schema = SchemaObject | ReferenceObject;
type Model = Type<unknown>;
type ResultOptions = {
  description?: string;
  list?: boolean;
  /** Wrap the result under data[key]. */
  key?: string;
  /** withPagination() wraps the array under data[page] and adds meta and link. */
  page?: string;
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
      ...(options.page ? paging : {}),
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
