import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';

import { runMigrations, type MigrationOutcome } from '@payments-lab/db';

import { withDockerDiagnostics } from './docker';

/**
 * Kept in step with deploy/compose/docker-compose.yml by hand. Tests running
 * against a different major than local development would defeat the point of
 * using a real database.
 */
export const POSTGRES_IMAGE = 'postgres:17.10-alpine';

export interface TestPostgres {
  /** libpq connection string pointing at the container's mapped port. */
  readonly connectionString: string;
  /** Applies every migration in db/migrations against this container. */
  readonly migrate: () => Promise<MigrationOutcome>;
  /** Opens a connected client. The caller owns it and must `end()` it. */
  readonly connect: () => Promise<Client>;
  /** Stops and removes the container. */
  readonly stop: () => Promise<void>;
}

/**
 * Starts a throwaway PostgreSQL and returns handles to it.
 *
 * One container per test file, started in `beforeAll`. Sharing a container
 * across files would reintroduce the cross-test coupling this is meant to avoid,
 * and starting one per test case is too slow to keep the suite honest.
 */
export async function startTestPostgres(): Promise<TestPostgres> {
  const container: StartedPostgreSqlContainer = await withDockerDiagnostics(() =>
    new PostgreSqlContainer(POSTGRES_IMAGE)
      .withDatabase('payments')
      .withUsername('payments')
      .withPassword('payments')
      // fsync off is safe and much faster for a container that is deleted at the
      // end of the file. Never do this to a database that holds money.
      .withCommand(['postgres', '-c', 'fsync=off', '-c', 'wal_level=logical'])
      .start(),
  );

  const connectionString = container.getConnectionUri();

  return {
    connectionString,
    migrate: () => runMigrations({ connectionString }),
    connect: async () => {
      const client = new Client({ connectionString });
      await client.connect();
      return client;
    },
    stop: async () => {
      await container.stop();
    },
  };
}
