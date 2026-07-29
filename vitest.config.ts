import { defineConfig } from 'vitest/config';

/**
 * No SWC plugin here, deliberately.
 *
 * The usual NestJS + Vitest recipe bolts on `unplugin-swc` because esbuild never
 * emitted `design:paramtypes`, and without that metadata Nest cannot resolve
 * constructor injection. Vite 8 transforms TypeScript with Oxc, which reads
 * `experimentalDecorators` and `emitDecoratorMetadata` straight out of tsconfig
 * and emits the metadata correctly. Measured, not assumed: flipping
 * `emitDecoratorMetadata` to false makes apps/payments-api/test/di-metadata.spec.ts
 * fail, which is exactly what that test is there to catch.
 */
const INTEGRATION_GLOB = '**/*.integration.spec.ts';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          globals: true,
          include: ['{apps,packages,db}/**/*.spec.ts'],
          exclude: ['**/node_modules/**', INTEGRATION_GLOB],
        },
      },
      {
        test: {
          name: 'integration',
          globals: true,
          include: [INTEGRATION_GLOB],
          exclude: ['**/node_modules/**'],
          // Pulling a Postgres image on a cold cache is slow, and a timeout here
          // would look like a product bug instead of a slow download.
          testTimeout: 120_000,
          hookTimeout: 180_000,
          // One container per file; running files in parallel would mean N
          // Postgres containers competing for the same laptop.
          fileParallelism: false,
        },
      },
    ],
  },
});
