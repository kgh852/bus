import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { RoutePositions, Snapshot } from '@bus/shared';
import { createServer } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CatalogService } from '../catalog/catalog.service.js';
import { Metrics } from '../ops/metrics.js';
import { LiveController } from './live.controller.js';
import { LiveState } from './live.state.js';
import { LiveStreams } from './live.streams.js';
import { StreamLimits } from './stream-limits.js';
import { Viewers } from './viewers.js';

let catalogReady = true;
const catalog = {
  current: () => (catalogReady ? { version: 'v1', routes: [], stops: [] } : null),
  hasRoute: (id: string) => id === 'r1',
  hasStop: (id: string) => id === 's1' || id === 's2',
};
const live = new LiveState();
let viewers: Viewers;
let streams: LiveStreams;

@Module({
  controllers: [LiveController],
  providers: [
    { provide: CatalogService, useValue: catalog },
    { provide: LiveStreams, useFactory: () => streams },
  ],
})
class TestModule {}

const positions = (routeId: string, age = 0, text = 'p'): RoutePositions => {
  const fetchedAt = Date.now() - age;
  return { routeId, fetchedAt, buses: [{ plate: text, lat: 35, lng: 128, order: 1, fetchedAt }] };
};

interface Event {
  type: string;
  data: unknown;
}

class Client {
  events: Event[] = [];
  beats = 0;
  ended = false;
  private readonly abort = new AbortController();
  constructor(
    readonly response: Response,
    abort: AbortController,
  ) {
    this.abort = abort;
    void this.read().catch(() => {});
  }
  static async open(query = '', headers: Record<string, string> = {}) {
    const abort = new AbortController();
    const response = await fetch(`${url}/api/live${query}`, { signal: abort.signal, headers });
    return new Client(response, abort);
  }
  close() {
    this.abort.abort();
  }
  private async read() {
    let text = '';
    for await (const chunk of this.response.body?.pipeThrough(new TextDecoderStream()) ?? []) {
      text += chunk;
      const blocks = text.split('\n\n');
      text = blocks.pop() ?? '';
      for (const block of blocks) this.take(block);
    }
    this.ended = true;
  }
  private take(block: string) {
    if (block.startsWith('event: beat\n')) return void this.beats++;
    const [type, data] = block.split('\n').map((line) => line.slice(line.indexOf(': ') + 2));
    this.events.push({ type: type ?? '', data: JSON.parse(data ?? '') });
  }
}

let app: NestExpressApplication;
let url: string;
let metrics: Metrics;
const clients: Client[] = [];

async function start(trustedProxies = 0) {
  viewers = new Viewers();
  metrics = new Metrics();
  streams = new LiveStreams(live, viewers, new StreamLimits(), { heartbeatMs: 50 });
  app = await NestFactory.create<NestExpressApplication>(TestModule, {
    logger: false,
    forceCloseConnections: true,
  });
  app.set('trust proxy', trustedProxies);
  app.use(metrics.observeHttp);
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
}

const open = async (query = '', headers = {}) => {
  const client = await Client.open(query, headers);
  clients.push(client);
  return client;
};

describe('GET /api/live', () => {
  beforeEach(async () => {
    catalogReady = true;
    live.removeRoutesExcept(() => false);
    live.setStatus({ state: 'live', sweepMs: 180_000, focusMs: 5_000, arrivals: true });
    await start();
  });

  afterEach(async () => {
    for (const client of clients.splice(0)) client.close();
    streams.close();
    await app.close();
  });

  it('starts with a snapshot, then sends changes', async () => {
    live.setPositions(positions('r1'));
    const client = await open('?route=r1');
    await vi.waitFor(() => expect(client.events).toHaveLength(1));
    const snapshot = client.events[0]?.data as Snapshot;
    expect(client.events[0]?.type).toBe('snapshot');
    expect(snapshot.catalogVersion).toBe('v1');
    expect(Math.abs(snapshot.now - Date.now())).toBeLessThan(1_000);
    expect(snapshot.positions.map((route) => route.routeId)).toEqual(['r1']);
    expect(snapshot.status.state).toBe('live');
    expect(viewers.routes()).toEqual(['r1']);

    const next = positions('r2');
    live.setPositions(next);
    await vi.waitFor(() => expect(client.events[1]).toEqual({ type: 'positions', data: next }));
  });

  it('does not count a visitor who left before the stream opened', async () => {
    let opened = false;
    const server = createServer((_, response) => {
      response.once('close', () => {
        streams.open({ routeId: 'r1', stopId: null }, 'a', 'v1', response as never);
        opened = true;
      });
      socket.destroy();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
    socket.write('GET / HTTP/1.1\r\nhost: a\r\n\r\n');
    await vi.waitFor(() => expect(opened).toBe(true));
    server.close();
    expect(viewers.count).toBe(0);
  });

  it('sets headers that keep proxies from holding the stream back', async () => {
    const { headers } = (await open()).response;
    expect(headers.get('content-type')).toBe('text/event-stream');
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('x-accel-buffering')).toBe('no');
  });

  it('leaves out positions from long ago', async () => {
    live.setPositions(positions('r1', 11 * 60_000));
    live.setPositions(positions('r2', 9 * 60_000));
    const client = await open();
    await vi.waitFor(() => expect(client.events).toHaveLength(1));
    const routes = (client.events[0]?.data as Snapshot).positions.map((route) => route.routeId);
    expect(routes).toEqual(['r2']);
  });

  it('sends arrivals only to viewers of that stop', async () => {
    const at = await open('?stop=s1');
    const elsewhere = await open('?stop=s2');
    await vi.waitFor(() => expect(elsewhere.events).toHaveLength(1));
    live.setArrivals({ stopId: 's1', fetchedAt: 1, arrivals: [] });
    live.setStatus({ state: 'exhausted', sweepMs: null, focusMs: null, arrivals: true });
    await vi.waitFor(() => expect(elsewhere.events).toHaveLength(2));
    await vi.waitFor(() => expect(at.events).toHaveLength(3));
    expect(at.events[1]?.type).toBe('arrivals');
    expect(elsewhere.events[1]?.type).toBe('status');
    const later = await open('?stop=s1');
    await vi.waitFor(() => expect(later.events).toHaveLength(1));
    expect((later.events[0]?.data as Snapshot).arrivals?.stopId).toBe('s1');
  });

  it.each([
    ['?route=nope', 404],
    ['?stop=nope', 404],
    ['?route=r1&route=r1', 400],
    ['?stop=s1&stop=s2', 400],
  ])('refuses %s', async (query, status) => {
    expect((await open(query)).response.status).toBe(status);
    expect(viewers.count).toBe(0);
  });

  it('answers 503 before there is a catalog', async () => {
    catalogReady = false;
    expect((await open()).response.status).toBe(503);
  });

  it('forgets viewers who leave', async () => {
    for (let round = 0; round < 10; round++) {
      const opened = await Promise.all(Array.from({ length: 10 }, () => Client.open('?route=r1')));
      for (const client of opened) client.close();
      await vi.waitFor(() => expect(viewers.count).toBe(0));
    }
    expect((await open()).response.status).toBe(200);
  });

  it('refuses the 21st stream of one address whatever it claims to be', async () => {
    for (let i = 0; i < 20; i++) await open('', { 'x-forwarded-for': `203.0.113.${i}` });
    expect((await open('', { 'x-forwarded-for': '203.0.113.99' })).response.status).toBe(429);
  });

  it('reads the address the trusted proxy added', async () => {
    streams.close();
    await app.close();
    await start(1);
    for (let i = 0; i < 20; i++)
      await open('', { 'x-forwarded-for': `198.51.100.${i}, 203.0.113.1` });
    expect(
      (await open('', { 'x-forwarded-for': '198.51.100.99, 203.0.113.1' })).response.status,
    ).toBe(429);
    expect((await open('', { 'x-forwarded-for': '203.0.113.2' })).response.status).toBe(200);
  });

  it('refuses more than 200 streams', async () => {
    streams.close();
    await app.close();
    await start(1);
    for (let i = 0; i < 200; i++) await open('', { 'x-forwarded-for': `203.0.113.${i}` });
    expect((await open('', { 'x-forwarded-for': '198.51.100.1' })).response.status).toBe(503);
  });

  it('drops a client that stops reading', async () => {
    const { port, hostname } = new URL(url);
    const socket = connect(Number(port), hostname);
    socket.on('error', () => {});
    socket.write('GET /api/live HTTP/1.1\r\nhost: x\r\n\r\n');
    socket.pause();
    await vi.waitFor(() => expect(viewers.count).toBe(1));
    const large = positions('r1', 0, 'x'.repeat(200_000));
    for (let i = 0; i < 200 && viewers.count > 0; i++) {
      live.setPositions(large);
      await new Promise((done) => setTimeout(done, 2));
    }
    expect(viewers.count).toBe(0);
    socket.destroy();
  });

  it('sends heartbeats', async () => {
    const client = await open();
    await vi.waitFor(() => expect(client.beats).toBeGreaterThan(1));
  });

  it('ends every stream on shutdown and takes no new ones', async () => {
    const client = await open();
    streams.close();
    await vi.waitFor(() => expect(client.ended).toBe(true));
    expect(viewers.count).toBe(0);
    expect((await open()).response.status).toBe(503);
  });

  it('counts streams but leaves them out of the duration', async () => {
    (await open()).close();
    await vi.waitFor(async () => {
      const text = await metrics.registry.metrics();
      expect(text).toContain('bus_http_requests_total{route="/api/live",code="200"} 1');
      expect(text).not.toContain('seconds_count{route="/api/live"');
    });
  });
});
