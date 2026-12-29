import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Metrics } from './metrics.js';
import { createOpsServer } from './ops.server.js';
import { Readiness } from './readiness.js';

@Controller('api/things')
class ThingsController {
  @Get(':id')
  thing() {
    return { ok: true };
  }
}

@Module({ controllers: [ThingsController] })
class ThingsModule {}

describe('ops', () => {
  const closers: (() => unknown)[] = [];
  let readiness: Readiness;
  let metrics: Metrics;
  let ops: string;

  beforeEach(async () => {
    readiness = new Readiness();
    metrics = new Metrics();
    const server = createOpsServer(metrics, readiness);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    closers.push(() => server.close());
    ops = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
  });

  const status = async (path: string) => (await fetch(ops + path)).status;

  it('is ready only between start and draining', async () => {
    expect(await status('/readyz')).toBe(503);
    readiness.setReady();
    expect(await status('/readyz')).toBe(200);
    readiness.setDraining();
    expect(await status('/readyz')).toBe(503);
    readiness.setReady();
    expect(await status('/readyz')).toBe(503);
  });

  it('stays healthy whatever the readiness', async () => {
    expect(await status('/healthz')).toBe(200);
    readiness.setDraining();
    expect(await status('/healthz')).toBe(200);
  });

  it('answers 404 to anything else', async () => {
    expect(await status('/env')).toBe(404);
  });

  it('counts requests by route pattern', async () => {
    const app = await NestFactory.create(ThingsModule, { logger: false });
    app.use(metrics.observeHttp);
    await app.listen(0, '127.0.0.1');
    closers.push(() => app.close());
    const base = await app.getUrl();
    await fetch(`${base}/api/things/secret-id`);
    await fetch(`${base}/nowhere/secret-id`);

    const text = await (await fetch(`${ops}/metrics`)).text();
    expect(text).toContain('bus_http_requests_total{route="/api/things/:id",code="200"} 1');
    expect(text).toContain('bus_http_requests_total{route="unmatched",code="404"} 1');
    expect(text).toContain(
      'bus_http_request_duration_seconds_count{route="/api/things/:id",code="200"} 1',
    );
    expect(text).not.toContain('secret-id');
  });
});
