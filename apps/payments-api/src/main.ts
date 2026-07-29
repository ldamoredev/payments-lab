// `reflect-metadata` must be imported before anything decorated is loaded — it
// installs the metadata store that NestJS reads to resolve constructor types.
import 'reflect-metadata';

// ---------------------------------------------------------------------------
// S8 note, written down now so it is not discovered the hard way later:
// OpenTelemetry initialisation goes HERE, above the NestFactory import, not
// below it. The auto-instrumentations patch modules as they are required, so
// anything already imported by the time the SDK starts is never instrumented,
// and the result is a trace with no spans and no error message.
// ---------------------------------------------------------------------------

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

import { AppModule } from './app.module';

const DEFAULT_PORT = 3000;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);

  // Wires SIGTERM/SIGINT into Nest's lifecycle hooks (onModuleDestroy,
  // beforeApplicationShutdown, onApplicationShutdown). S11 depends on this to
  // drain in-flight work instead of dropping payments on every deploy.
  app.enableShutdownHooks();

  const port = Number(process.env['PORT'] ?? DEFAULT_PORT);
  await app.listen(port);

  new Logger('bootstrap').log(`payments-api listening on http://localhost:${port}`);
}

void bootstrap();
