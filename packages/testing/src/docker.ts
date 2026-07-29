/**
 * Thrown when the integration suite cannot reach a container runtime.
 *
 * Testcontainers' own failure for a stopped daemon is a wall of strategy-probing
 * output that buries the one line that matters. Integration tests here are
 * supposed to fail loudly and obviously when Docker is down, never to be silently
 * skipped: a suite that quietly stops covering Postgres is worse than a red one.
 */
export class DockerUnavailableError extends Error {
  constructor(cause: unknown) {
    super(
      [
        'Docker is not reachable, so this integration test cannot run.',
        '',
        'These tests use Testcontainers against a real PostgreSQL. They are never',
        'skipped and never mocked — the bugs worth catching live at the database',
        'boundary.',
        '',
        'Fix it with one of:',
        '  - start Docker Desktop, or `colima start`',
        '  - check `docker info` returns without error',
        '  - if you use a non-default socket, export DOCKER_HOST',
        '',
        `Underlying error: ${describe(cause)}`,
      ].join('\n'),
      { cause },
    );
    this.name = 'DockerUnavailableError';
  }
}

function describe(cause: unknown): string {
  if (cause instanceof Error) {
    return cause.message;
  }
  return String(cause);
}

/**
 * Signatures emitted by Testcontainers / dockerode when no container runtime
 * answers. Matching on message text is unpleasant but it is the only stable
 * surface: the underlying errors are plain `Error`s with no error code.
 */
const DAEMON_DOWN_SIGNATURES = [
  'could not find a working container runtime strategy',
  'cannot connect to the docker daemon',
  'connect enoent',
  'connect econnrefused',
  'docker_host',
  'no such file or directory',
];

export function isDockerUnavailable(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
  const causeMessage =
    error instanceof Error && error.cause !== undefined
      ? String(error.cause instanceof Error ? error.cause.message : error.cause).toLowerCase()
      : '';

  return DAEMON_DOWN_SIGNATURES.some(
    (signature) => message.includes(signature) || causeMessage.includes(signature),
  );
}

/**
 * Runs `start`, converting a dead-daemon failure into {@link DockerUnavailableError}
 * and letting every other failure through untouched — a container that starts and
 * then fails its wait strategy is a real bug, not a missing Docker.
 */
export async function withDockerDiagnostics<T>(start: () => Promise<T>): Promise<T> {
  try {
    return await start();
  } catch (error) {
    if (isDockerUnavailable(error)) {
      throw new DockerUnavailableError(error);
    }
    throw error;
  }
}
