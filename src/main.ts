import { NestFactory, Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { setupSwagger } from './common/swagger/document';
import { AppModule } from './app.module';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { validationExceptionFactory } from './common/validation/validation-exception.factory';

// Handle BigInt JSON serialization cleanly across all Prisma returns
(BigInt.prototype as unknown as { toJSON: () => string }).toJSON = function (
  this: bigint,
) {
  return this.toString();
};

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
  });

  // Behind a load balancer every request comes from its address. TRUST_PROXY: how many proxies are
  // in front, so req.ip is the shopper's own address (rate limits, login history).
  const proxies = Number(process.env.TRUST_PROXY);
  if (proxies > 0) app.set('trust proxy', proxies);

  // Production: only our own frontends. Development: any origin (local ports vary).
  const allowedOrigins = [
    process.env.MARKETPLACE_URL,
    process.env.SELLER_PANEL_URL,
    process.env.ADMIN_PANEL_URL,
    ...(process.env.CORS_ORIGINS ?? '').split(','),
  ]
    .map((origin) => origin?.trim())
    .filter((origin): origin is string => Boolean(origin));

  app.enableCors({
    origin: process.env.NODE_ENV === 'production' ? allowedOrigins : true,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: false,
      // Friendly field-level messages instead of class-validator defaults.
      exceptionFactory: validationExceptionFactory,
    }),
  );

  app.useGlobalInterceptors(new TransformInterceptor(app.get(Reflector)));
  app.useGlobalFilters(new HttpExceptionFilter());

  // Only when development is set explicitly: a server with NODE_ENV missing stays closed.
  const isDev = process.env.NODE_ENV === 'development';
  if (isDev) setupSwagger(app);

  // Development answers this computer only (every OTP is 123456 there). HOST=0.0.0.0 opens it to
  // the network, e.g. to test on a phone.
  const host = process.env.HOST || (isDev ? '127.0.0.1' : undefined);
  const port = process.env.PORT || 3001;
  await (host ? app.listen(port, host) : app.listen(port));
  console.log(
    `Application is running on: http://localhost:${port} (${
      isDev ? 'development, API docs at /docs' : 'production mode, API docs off'
    })`,
  );
}

bootstrap();
