import 'reflect-metadata';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module';
import type { HealthResponse } from '../src/health/health.controller';

describe('GET /health', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    // Port 0 lets the OS pick a free port, so a stray dev server on 3000 cannot
    // make this suite flaky.
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports the process as live', async () => {
    const response = await fetch(`${baseUrl}/health`);

    expect(response.status).toBe(200);

    const body = (await response.json()) as HealthResponse;
    expect(body.status).toBe('ok');
    expect(body.service).toBe('payments-api');
    expect(body.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('does not answer on an unknown route', async () => {
    const response = await fetch(`${baseUrl}/health/ready`);

    // /health/live and /health/ready arrive in S11. Asserting the 404 now means
    // the day they appear, this test fails and forces the split to be deliberate.
    expect(response.status).toBe(404);
  });
});
