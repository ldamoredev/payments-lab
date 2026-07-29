import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { Client } from 'pg';

/**
 * Directory holding the .sql files, resolved relative to this source file so it
 * works the same from a test, from the CLI and from a container.
 */
export const MIGRATIONS_DIR = resolve(__dirname, '..', 'migrations');

/**
 * Key for `pg_advisory_lock`. Any constant works as long as nothing else in the
 * system picks the same one. Session-scoped, so it must be taken and released on
 * the same connection.
 */
const MIGRATION_LOCK_KEY = 8_274_531;

/** `0004_add_outbox_index.sql` -> version `0004`, name `add_outbox_index`. */
const FILENAME_PATTERN = /^(\d{4})_([a-z0-9_]+)\.sql$/;

export interface Migration {
  readonly version: string;
  readonly name: string;
  readonly filename: string;
  readonly sql: string;
  readonly checksum: string;
}

export interface MigrationOutcome {
  /** Versions applied by this run, in order. */
  readonly applied: readonly string[];
  /** Versions that were already recorded before this run. */
  readonly skipped: readonly string[];
}

export class MigrationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'MigrationError';
  }
}

function checksumOf(sql: string): string {
  // Normalise line endings so a file that round-trips through a Windows editor
  // does not look like a tampered migration.
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

/**
 * Reads every migration file from `dir`, sorted by version.
 *
 * Anything in the directory that is not a `.sql` file is ignored; a `.sql` file
 * that does not match the naming convention is a hard error, because a silently
 * skipped migration is the kind of bug that only shows up in production.
 */
export async function loadMigrations(dir: string = MIGRATIONS_DIR): Promise<Migration[]> {
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch (cause) {
    throw new MigrationError(`Cannot read migrations directory: ${dir}`, { cause });
  }

  const sqlFiles = entries.filter((entry) => entry.endsWith('.sql')).sort();

  const migrations: Migration[] = [];
  const seenVersions = new Map<string, string>();

  for (const filename of sqlFiles) {
    const match = FILENAME_PATTERN.exec(filename);
    if (match === null) {
      throw new MigrationError(
        `Migration filename "${filename}" does not match the required NNNN_snake_case_name.sql convention.`,
      );
    }

    const version = match[1] as string;
    const name = match[2] as string;

    const previous = seenVersions.get(version);
    if (previous !== undefined) {
      throw new MigrationError(
        `Duplicate migration version ${version}: "${previous}" and "${filename}". Versions must be unique.`,
      );
    }
    seenVersions.set(version, filename);

    const sql = await readFile(join(dir, filename), 'utf8');
    migrations.push({ version, name, filename, sql, checksum: checksumOf(sql) });
  }

  return migrations;
}

async function ensureMigrationsTable(client: Client): Promise<void> {
  // Bootstrapped by the runner rather than by 0001, for the obvious reason that
  // 0001 cannot record itself in a table that does not exist yet.
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version     TEXT        PRIMARY KEY,
      name        TEXT        NOT NULL,
      checksum    TEXT        NOT NULL,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

async function readAppliedChecksums(client: Client): Promise<Map<string, string>> {
  const result = await client.query<{ version: string; checksum: string }>(
    'SELECT version, checksum FROM schema_migrations',
  );
  return new Map(result.rows.map((row) => [row.version, row.checksum]));
}

/**
 * Applies every pending migration, in version order, each one inside its own
 * transaction together with its bookkeeping row. If a migration fails, that
 * migration is rolled back whole and nothing after it runs.
 *
 * Concurrency is handled with a session-level advisory lock, so two API pods
 * booting at the same time cannot both try to create the same table.
 *
 * There is deliberately no `down`. A rollback is a new forward migration — same
 * append-only reasoning the ledger uses in S2.
 */
export async function runMigrations(options: {
  readonly connectionString: string;
  readonly migrationsDir?: string;
  /** Called once per applied migration. Handy for CLI output; silent by default. */
  readonly onApplied?: (migration: Migration) => void;
}): Promise<MigrationOutcome> {
  const migrations = await loadMigrations(options.migrationsDir ?? MIGRATIONS_DIR);

  const client = new Client({ connectionString: options.connectionString });
  await client.connect();

  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await ensureMigrationsTable(client);

    const alreadyApplied = await readAppliedChecksums(client);

    for (const migration of migrations) {
      const recordedChecksum = alreadyApplied.get(migration.version);

      if (recordedChecksum !== undefined) {
        if (recordedChecksum !== migration.checksum) {
          throw new MigrationError(
            `Migration ${migration.filename} was modified after being applied. ` +
              `Recorded checksum ${recordedChecksum}, file checksum ${migration.checksum}. ` +
              `Applied migrations are immutable: write a new migration instead.`,
          );
        }
        skipped.push(migration.version);
        continue;
      }

      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        await client.query(
          'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
          [migration.version, migration.name, migration.checksum],
        );
        await client.query('COMMIT');
      } catch (cause) {
        await client.query('ROLLBACK');
        throw new MigrationError(`Migration ${migration.filename} failed and was rolled back.`, {
          cause,
        });
      }

      applied.push(migration.version);
      options.onApplied?.(migration);
    }
  } finally {
    // Releasing the lock explicitly is belt and braces: closing the session drops
    // it anyway. Doing both means a hung `client.end()` cannot wedge other pods.
    try {
      await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
    } catch {
      // The connection is already gone; the lock went with it.
    }
    await client.end();
  }

  return { applied, skipped };
}
