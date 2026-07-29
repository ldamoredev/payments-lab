import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MIGRATIONS_DIR, MigrationError, runMigrations } from '@payments-lab/db';
import { startTestPostgres, type TestPostgres } from '@payments-lab/testing';

/**
 * The point of this file is to prove the whole bottom of the stack is real:
 * a genuine PostgreSQL starts, plain-SQL migrations apply to it, and the
 * bookkeeping survives a second run. No mocks. If Docker is down this fails with
 * a readable message rather than being skipped.
 */
describe('database integration', () => {
  let pg: TestPostgres;

  beforeAll(async () => {
    pg = await startTestPostgres();
  });

  afterAll(async () => {
    await pg?.stop();
  });

  it('connects to a real postgres 17', async () => {
    const client = await pg.connect();
    try {
      const { rows } = await client.query<{ major: string }>(
        "SELECT split_part(current_setting('server_version'), '.', 1) AS major",
      );
      expect(rows[0]?.major).toBe('17');
    } finally {
      await client.end();
    }
  });

  it('applies the baseline migration', async () => {
    const outcome = await pg.migrate();

    expect(outcome.applied).toEqual(['0001']);

    const client = await pg.connect();
    try {
      const { rows } = await client.query<{ version: string; name: string }>(
        'SELECT version, name FROM schema_migrations ORDER BY version',
      );
      expect(rows).toEqual([{ version: '0001', name: 'baseline' }]);
    } finally {
      await client.end();
    }
  });

  it('is idempotent: running again applies nothing', async () => {
    const outcome = await pg.migrate();

    expect(outcome.applied).toEqual([]);
    expect(outcome.skipped).toEqual(['0001']);
  });

  it('refuses to run when an already-applied migration was edited', async () => {
    // Copy the real baseline into a temp dir, apply it, then tamper with it.
    // An edited migration that silently does nothing on machines that already
    // ran it is how two environments drift apart without anyone noticing.
    const dir = await mkdtemp(join(tmpdir(), 'payments-lab-migrations-'));
    const file = join(dir, '0001_baseline.sql');
    await writeFile(file, await readFile(join(MIGRATIONS_DIR, '0001_baseline.sql'), 'utf8'));

    const client = await pg.connect();
    try {
      await client.query('DROP TABLE IF EXISTS schema_migrations');
    } finally {
      await client.end();
    }

    await runMigrations({ connectionString: pg.connectionString, migrationsDir: dir });
    await writeFile(file, '-- tampered\nSELECT 1;\n');

    await expect(
      runMigrations({ connectionString: pg.connectionString, migrationsDir: dir }),
    ).rejects.toThrow(MigrationError);
  });
});
