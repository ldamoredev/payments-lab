import { describe, expect, it } from 'vitest';

import { DockerUnavailableError, isDockerUnavailable, withDockerDiagnostics } from '../src/docker';

describe('docker diagnostics', () => {
  it('recognises a stopped daemon', () => {
    expect(
      isDockerUnavailable(new Error('Could not find a working container runtime strategy')),
    ).toBe(true);
    expect(
      isDockerUnavailable(new Error('connect ENOENT /var/run/docker.sock')),
    ).toBe(true);
  });

  it('does not claim Docker is down for an unrelated failure', () => {
    expect(isDockerUnavailable(new Error('relation "postgres" does not exist'))).toBe(false);
  });

  it('tells the reader how to fix it', () => {
    const error = new DockerUnavailableError(new Error('connect ECONNREFUSED'));

    expect(error.message).toContain('Docker is not reachable');
    expect(error.message).toContain('colima start');
    expect(error.message).toContain('DOCKER_HOST');
    // The original failure survives, so a genuinely weird cause is still visible.
    expect(error.message).toContain('connect ECONNREFUSED');
  });

  it('lets a real container failure through untouched', async () => {
    const waitStrategyTimeout = new Error('Wait strategy timed out after 60000ms');

    await expect(
      withDockerDiagnostics(() => Promise.reject(waitStrategyTimeout)),
    ).rejects.toBe(waitStrategyTimeout);
  });
});
