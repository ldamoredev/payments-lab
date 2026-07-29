/**
 * Applies pending migrations against DATABASE_URL.
 *
 *   pnpm migrate
 *
 * Reads .env if present. Prints what it did, exits non-zero on failure so it can
 * be dropped into CI or a Kubernetes init container without further ceremony.
 */
import { runMigrations } from '@payments-lab/db';

async function main(): Promise<void> {
  const connectionString = process.env['DATABASE_URL'];

  if (connectionString === undefined || connectionString.trim() === '') {
    throw new Error(
      'DATABASE_URL is not set. Copy .env.example to .env, or export it inline:\n' +
        '  DATABASE_URL=postgres://payments:payments@localhost:5432/payments pnpm migrate',
    );
  }

  const outcome = await runMigrations({
    connectionString,
    onApplied: (migration) => {
      console.log(`  applied ${migration.filename}`);
    },
  });

  if (outcome.applied.length === 0) {
    console.log(`Nothing to do. ${outcome.skipped.length} migration(s) already applied.`);
    return;
  }

  console.log(`Applied ${outcome.applied.length} migration(s).`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  if (error instanceof Error && error.cause !== undefined) {
    console.error('Caused by:', error.cause);
  }
  process.exitCode = 1;
});
