import { ValidationPipe } from '@nestjs/common';
import { NestFastifyApplication } from '@nestjs/platform-fastify';

/**
 * Request-handling configuration shared by production bootstrap and tests.
 *
 * It lives outside `main.ts` so an end-to-end test exercises the same pipeline
 * the service actually runs. When this was inlined in `bootstrap()`, tests
 * built the app straight from AppModule and silently ran with NO validation,
 * which made invalid payloads look accepted.
 */
export function configureApp(app: NestFastifyApplication): void {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
}
