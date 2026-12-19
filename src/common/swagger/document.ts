import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import type {
  OperationObject,
  SchemaObject,
} from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { checkoutInputs } from './checkout-inputs';
import { couponInputs } from './coupon-inputs';
import { homepageInputs } from './homepage-inputs';

const errors: Record<string, string> = {
  400: 'Invalid input. See errors for field-level feedback.',
  401: 'Invalid credentials, inactive account or missing or expired session.',
  403: 'Insufficient access.',
  404: 'The requested resource was not found.',
  409: 'Conflict with existing data or a concurrent update.',
  413: 'Upload exceeds the file size limit.',
  429: 'Too many requests or verification attempts.',
  503: 'Service temporarily unavailable.',
  default:
    'Request failed. Use code for application logic and requestId for support.',
};

const errorSchema: SchemaObject = {
  type: 'object',
  required: ['status', 'statusCode', 'message', 'code', 'data', 'timestamp'],
  properties: {
    status: { type: 'boolean', enum: [false] },
    statusCode: { type: 'integer' },
    message: { type: 'string' },
    code: { type: 'string' },
    data: { type: 'object', nullable: true, example: null },
    errors: {
      type: 'array',
      items: {
        type: 'object',
        required: ['field', 'message'],
        properties: { field: { type: 'string' }, message: { type: 'string' } },
      },
    },
    details: { type: 'object', additionalProperties: true },
    timestamp: { type: 'string', format: 'date-time' },
    requestId: {
      type: 'string',
      format: 'uuid',
      description: 'Included on server errors.',
    },
  },
};

// Cross-field rules enforced by the services or @ValidateIf are invisible to the CLI plugin.
function describeInputs(
  schemas: NonNullable<NonNullable<OpenAPIObject['components']>['schemas']>,
) {
  const id = '00000000-0000-4000-8000-000000000001';
  const login = { method: 'LOGIN', phone: '9876543210' };
  const otpMethods: SchemaObject[] = [
    { properties: { method: { enum: ['LOGIN'] } }, required: ['phone'] },
    {
      properties: { method: { enum: ['EMAIL', 'MOBILE'] } },
      required: ['method'],
    },
    {
      properties: { method: { enum: ['NEW_MOBILE'] } },
      required: ['method', 'phone', 'changeToken'],
    },
  ];
  const rules: Record<string, SchemaObject> = {
    ...homepageInputs,
    ...checkoutInputs,
    ...couponInputs,
    SendOtpDto: { oneOf: otpMethods, example: login },
    VerifyOtpDto: { oneOf: otpMethods, example: { ...login, otp: '123456' } },
    AddressRefDto: {
      anyOf: [{ required: ['id'] }, { required: ['addressId'] }],
      example: { addressId: id },
    },
    AddToCartDto: {
      description:
        'Send listingId for a specific offer or variantId for the best available offer. listingId takes precedence.',
      anyOf: [{ required: ['listingId'] }, { required: ['variantId'] }],
      example: { listingId: id, quantity: 1 },
    },
    CreateListingsDto: {
      description:
        'Send one listing or a batch under items. The batch takes precedence.',
      anyOf: [
        { required: ['items'] },
        { required: ['productVariantId', 'sellerSku', 'mrp', 'sellingPrice'] },
      ],
      example: {
        productVariantId: id,
        sellerSku: 'TSHIRT-M',
        mrp: 999,
        sellingPrice: 799,
      },
    },
    AdjustStockDto: {
      anyOf: [
        { required: ['inventoryBalanceId'] },
        { required: ['sellerListingId', 'warehouseId'] },
      ],
      example: { inventoryBalanceId: id, delta: 5, type: 'ADJUSTMENT' },
    },
  };
  for (const [name, rule] of Object.entries(rules)) {
    if (schemas[name]) Object.assign(schemas[name], rule);
  }
}

const errorName = (code: string) =>
  code === 'default' ? 'DefaultError' : 'Error' + code;

function describeErrors(op: OperationObject, path: string, method: string) {
  const codes = new Set(['default']);
  if (op.parameters?.length || op.requestBody) codes.add('400');
  if (op.security?.length) {
    codes.add('401');
    codes.add('403');
  }
  if (path.includes('{')) codes.add('404');
  if (path === '/seller/auth/login' || path === '/admin/auth/verify-otp')
    codes.add('401');
  if (path === '/seller/auth/register') {
    codes.add('409');
    codes.add('503');
  }
  if (
    method !== 'get' &&
    op.requestBody &&
    op.security?.length &&
    !path.includes('/auth/')
  )
    codes.add('409');
  if (path.endsWith('-otp')) {
    codes.add('429');
    if (!path.endsWith('verify-otp')) codes.add('503');
  }
  if (
    op.requestBody &&
    'content' in op.requestBody &&
    !op.requestBody.content['application/json']
  )
    codes.add('413');
  const content = {
    'application/json': { schema: { $ref: '#/components/schemas/ApiError' } },
  };
  for (const [code, response] of Object.entries(op.responses)) {
    if (response && 'description' in response && /^[45]/.test(code))
      response.content ??= content;
  }
  for (const code of codes) {
    op.responses[code] ??= {
      $ref: '#/components/responses/' + errorName(code),
    };
  }
}

export function createApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Ad2Ship Marketplace API')
    .setVersion('1.0')
    .setDescription(
      [
        'Customer app, seller panel, admin panel and shared catalog.',
        'Use **Authorize** with the raw token from the matching login. Clear other tokens before trying a shared catalog operation.',
        '**User** - POST /user/auth/send-otp then /user/auth/verify-otp with method LOGIN.',
        '**Seller** - POST /seller/auth/login with email and password.',
        '**Admin** - POST /admin/auth/send-otp then /admin/auth/verify-otp with identifier and otp.',
        '**Homepages** - admins edit a draft under /admin/homepages/app or /web, preview it, then publish, schedule or roll back. Shoppers read GET /user/home/app (Flutter) or GET /user/home/web (website) without a token.',
        '**Checkout** - POST /user/checkout/preview works out a cart or Buy Now order and gives a checkoutToken; POST /user/orders places it with that token and an Idempotency-Key header. Admins set fees under /admin/settings/checkout-rules.',
        '**Coupons** - one per cart and order, never combined. GET /user/checkout/coupons lists what fits and marks the best one; POST /user/cart/coupon keeps the choice, but checkout only uses the couponCode that is sent. Admins manage them under /admin/coupons; sellers agree to pay a share under /seller/campaigns. Seller-funded drafts, previews and approval status are under /seller/coupons. Admin review needs coupon.review.',
        'JSON responses include status, statusCode, message and data. Paged lists add meta and link. File downloads return binary content. Only use test accounts and synthetic data in Try it out.',
      ].join('\n\n'),
    )
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Customer auth_token or data.token',
      },
      'user',
    )
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Seller auth_token',
      },
      'seller',
    )
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Admin auth_token',
      },
      'admin',
    )
    .build();
  const spec = SwaggerModule.createDocument(app, config);
  const components = (spec.components ??= {});
  (components.schemas ??= {}).ApiError = errorSchema;
  describeInputs(components.schemas);
  components.responses ??= {};
  for (const [code, description] of Object.entries(errors)) {
    components.responses[errorName(code)] = {
      description,
      content: {
        'application/json': {
          schema: { $ref: '#/components/schemas/ApiError' },
        },
      },
    };
  }
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      const op = item[method];
      if (!op) continue;
      describeErrors(op, path, method);
      for (const param of op.parameters ?? []) {
        // Swagger 8 leaves multipleOf on query parameters instead of the numeric schema.
        if ('multipleOf' in param && 'schema' in param && param.schema) {
          Object.assign(param.schema, { multipleOf: param.multipleOf });
          Reflect.deleteProperty(param, 'multipleOf');
        }
        if (!('in' in param) || param.in !== 'path') continue;
        if (param.name === 'ref' && path.includes('/kyc/'))
          param.description = 'Document UUID or type, e.g. PAN_CARD.';
        else if (param.name === 'pincode')
          param.schema = { type: 'string', pattern: '^[1-9][0-9]{5}$' };
        else if (/id$/i.test(param.name) || param.name === 'ref')
          param.schema = { type: 'string', format: 'uuid' };
      }
    }
  }
  return spec;
}

export function setupSwagger(app: INestApplication) {
  const document = createApiDocument(app);
  SwaggerModule.setup('docs', app, document, {
    customSiteTitle: 'Ad2Ship API reference',
    swaggerOptions: {
      docExpansion: 'none',
      filter: true,
      tagsSorter: 'alpha',
      defaultModelsExpandDepth: -1,
      validatorUrl: null,
    },
  });
  return document;
}
