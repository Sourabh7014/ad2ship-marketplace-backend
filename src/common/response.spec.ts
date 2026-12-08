/// <reference types="jest" />

import { HttpStatus, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { Expose, Transform, Type } from 'class-transformer';
import { lastValueFrom, of } from 'rxjs';
import { HttpExceptionFilter } from './filters/http-exception.filter';
import { TransformInterceptor } from './interceptors/transform.interceptor';
import { AppError, SuccessMessage } from './messages/app-error';
import { BaseResource } from './resources/base.resource';
import { ResponseBuilder } from './utils/response-builder';

class ChildResource extends BaseResource {
  @Expose()
  id: string;
}

class RowResource extends BaseResource {
  @Expose()
  id: string;

  @Expose()
  amount: number;

  @Expose()
  createdAt: Date;

  @Expose()
  @Transform(({ obj }) => obj.name.toUpperCase())
  label: string;

  @Expose()
  @Type(() => ChildResource)
  children: ChildResource[];
}

class Routes {
  @SuccessMessage('KYC_STATUS_LOADED')
  withRouteMessage() {}

  withoutRouteMessage() {}
}

async function intercept(result: unknown, handler: () => void) {
  const context = {
    getHandler: () => handler,
    switchToHttp: () => ({ getResponse: () => ({ statusCode: 200 }) }),
  };
  const out = await lastValueFrom(
    new TransformInterceptor(new Reflector()).intercept(context as never, {
      handle: () => of(result),
    }),
  );
  return JSON.parse(JSON.stringify(out));
}

function filter(exception: unknown) {
  const json = jest.fn((body: Record<string, unknown>) => body);
  const res = { status: jest.fn((code: number) => ({ json, code })) };
  const host = {
    switchToHttp: () => ({
      getResponse: () => res,
      getRequest: () => ({ method: 'GET', originalUrl: '/x' }),
    }),
  };
  new HttpExceptionFilter().catch(exception, host as never);
  return { status: res.status.mock.calls[0][0], body: json.mock.calls[0][0] };
}

describe('BaseResource', () => {
  const row = {
    id: 7n,
    amount: new Prisma.Decimal('999.50'),
    createdAt: new Date('2026-11-20T10:00:00.000Z'),
    name: 'asha',
    passwordHash: 'secret',
    children: [{ id: 8n, token: 'secret' }],
  };

  it('keeps only exposed fields, BigInt → string, Decimal → number', () => {
    const out = JSON.parse(JSON.stringify(RowResource.transform(row)));
    expect(out).toEqual({
      id: '7',
      amount: 999.5,
      createdAt: '2026-11-20T10:00:00.000Z',
      label: 'ASHA',
      children: [{ id: '8' }],
    });
  });

  it('maps a list with collection()', () => {
    const out = RowResource.collection([row, { ...row, id: 9n }]);
    expect(out.map((r) => r.id)).toEqual(['7', '9']);
  });
});

describe('ResponseBuilder through TransformInterceptor', () => {
  it('uses the route message when the builder has none, and null data', async () => {
    const out = await intercept(
      ResponseBuilder.success(null),
      Routes.prototype.withRouteMessage,
    );
    expect(out).toEqual({
      status: true,
      statusCode: 200,
      message: 'KYC status loaded.',
      data: null,
    });
  });

  it("keeps the builder's message, data and extra keys", async () => {
    const out = await intercept(
      ResponseBuilder.asSuccess()
        .withMessage('PAN card saved.')
        .withData({ id: '1' })
        .with('auth_token', 'tok')
        .build(),
      Routes.prototype.withRouteMessage,
    );
    expect(out).toEqual({
      status: true,
      statusCode: 200,
      message: 'PAN card saved.',
      data: { id: '1' },
      auth_token: 'tok',
    });
  });

  it('sends paginated lists with meta and link', async () => {
    const out = await intercept(
      ResponseBuilder.asSuccess()
        .withPagination([{ id: '1' }], {
          total_pages: 3,
          current_page: 2,
          total_items: 45,
          per_page: 20,
        })
        .build(),
      Routes.prototype.withoutRouteMessage,
    );
    expect(out).toEqual({
      status: true,
      statusCode: 200,
      message: 'Request completed successfully.',
      data: { items: [{ id: '1' }] },
      meta: { total_pages: 3, current_page: 2, total_items: 45, per_page: 20 },
      link: { next: true, prev: true },
    });
  });

  it('wraps anything that is not builder output as data', async () => {
    const out = await intercept(
      { status: 'ok' },
      Routes.prototype.withoutRouteMessage,
    );
    expect(out.data).toEqual({ status: 'ok' });
  });
});

describe('ResponseBuilder errors through HttpExceptionFilter', () => {
  const thrown = (fn: () => unknown) => {
    try {
      fn();
    } catch (e) {
      return e;
    }
    throw new Error('did not throw');
  };

  it('keeps the message and status of notFound()', () => {
    const { status, body } = filter(
      thrown(() => ResponseBuilder.notFound('Product not found.')),
    );
    expect(status).toBe(404);
    expect(body).toMatchObject({
      status: false,
      statusCode: 404,
      code: 'NOT_FOUND',
      message: 'Product not found.',
      data: null,
    });
  });

  it('turns validationError() errors into [{ field, message }]', () => {
    const { status, body } = filter(
      thrown(() =>
        ResponseBuilder.validationError('Check the form.', {
          email: ['Email is required.'],
        }),
      ),
    );
    expect(status).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(body).toMatchObject({
      code: 'VALIDATION_FAILED',
      message: 'Check the form.',
      errors: [{ field: 'email', message: 'Email is required.' }],
    });
  });

  it('never sends the text of a 5xx', () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const { status, body } = filter(
      thrown(() => ResponseBuilder.error('db password wrong')),
    );
    expect(status).toBe(500);
    expect(body.code).toBe('INTERNAL_ERROR');
    expect(body.message).not.toContain('password');
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('still answers AppError with its catalog code', () => {
    const { body } = filter(new AppError('SELLER_NOT_FOUND'));
    expect(body.code).toBe('SELLER_NOT_FOUND');
  });
});
