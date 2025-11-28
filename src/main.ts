import { NestFactory } from '@nestjs/core';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import helmet from 'helmet'; import * as cookieParser from 'cookie-parser';
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: false,
      transform: true,

      exceptionFactory: (errors) => {
        const formattedErrors = errors.map(err => {
          return {
            field: err.property,
            errors: Object.values(err.constraints)
          }
        })

        return new BadRequestException({
          message: "Validation failed",
          errors: formattedErrors
        })
      }
    })
  )

  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({ origin: 'http://localhost:3001', credentials: true })
  await app.listen(3000);
}
bootstrap();
