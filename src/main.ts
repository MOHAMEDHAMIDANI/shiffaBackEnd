import './database/query-runner-guard';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import helmet from 'helmet';
import * as cookieParser from 'cookie-parser';
import * as compression from 'compression';
import * as Sentry from '@sentry/node';
import { ConfiguredIoAdapter } from './common/adapters/configured-io.adapter';
async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Trust all reverse proxy hops on private networks (Docker, Nginx, Cloudflare)
  app.set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.enableShutdownHooks();
  app.useWebSocketAdapter(new ConfiguredIoAdapter(app));
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,

      exceptionFactory: (errors) => {
        const getErrors = (err) => {
          const messages = [];
          if (err.constraints) {
            messages.push(...Object.values(err.constraints));
          }
          if (err.children && err.children.length > 0) {
            err.children.forEach((child) => {
              messages.push(...getErrors(child));
            });
          }
          return messages;
        };

        const formattedErrors = errors.map((err) => {
          return {
            field: err.property,
            errors: getErrors(err),
          };
        });

        return new BadRequestException({
          message: 'Validation failed',
          errors: formattedErrors,
        });
      },
    }),
  );

  app.use(helmet());
  app.use(cookieParser());
  app.use(compression());
  // Guard JSON and urlencoded bodies to 10 MB.
  // Multipart/form-data limits are enforced per-endpoint via Multer options.
  app.use(require('express').json({ limit: '10mb' }));
  app.use(require('express').urlencoded({ extended: true, limit: '10mb' }));
  app.useGlobalFilters(new AllExceptionsFilter());

  const configService = app.get(ConfigService);
  const corsOrigin = configService.get<string>(
    'CORS_ORIGIN',
    'http://localhost:3001',
  );
  app.enableCors({
    origin: corsOrigin.split(',').map((o) => o.trim()),
    credentials: true,
  });

  const sentryDsn = configService.get<string>('SENTRY_DSN');
  if (sentryDsn) {
    Sentry.init({
      dsn: sentryDsn,
      environment: configService.get<string>('NODE_ENV', 'development'),
      integrations: [
        // Add profiling integration
        require('@sentry/profiling-node').nodeProfilingIntegration(),
      ],
      tracesSampleRate: 1.0,
      profilesSampleRate: 1.0,
    });
  }

  // Swagger API documentation (non-production only)
  if (configService.get<string>('NODE_ENV') !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Shiffa API')
      .setDescription('Shiffa medical platform API documentation')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = configService.get<number>('PORT', 3000);
  await app.listen(port, '0.0.0.0');
  // Node ends any request after 5 min by default: a 100 MB APK upload on a slow connection was
  // cut off ("Request aborted" in multer). Allow 30 min; headers must still arrive quickly.
  const server = app.getHttpServer();
  server.requestTimeout = 30 * 60_000;
  server.headersTimeout = 60_000;
}
bootstrap();
