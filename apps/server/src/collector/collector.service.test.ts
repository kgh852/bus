import type { Arrival, BusPosition } from '@bus/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCatalog } from '../catalog/catalog.js';
import type { LiveChange } from '../live/live.state.js';
import { LiveState } from '../live/live.state.js';
import { Viewers } from '../live/viewers.js';
import { Metrics } from '../ops/metrics.js';
import { type Budget, type Operation, TagoError } from '../tago/tago.client.js';
import { CollectorService } from './collector.service.js';

const stops = [0, 1, 2, 3, 4, 5].map((i) => ({
  id: `s${i}`,
  name: `s${i}`,
  number: null,
  lat: 35.2,
  lng: 128.6 + i * 0.01,
}));
const catalog = createCatalog(
  ['r1', 'r2'].map((id) => ({
    id,
    name: id,
    type: '',
    startName: '',
    endName: '',
    stops: stops.map((stop, i) => ({ stopId: stop.id, order: i + 1, direction: 0 as const })),
  })),
  stops,
);
const METRES_PER_LNG = 111_195 * Math.cos((35.2 * Math.PI) / 180);

class FakeTago {
  calls: string[] = [];
  buses = new Map<string, BusPosition[]>();
  error: TagoError | null = null;
  arrivalsError: TagoError | null = null;
  left: Partial<Record<Operation, Budget>> = {};
  async positions(id: string) {
    this.calls.push(id);
    if (this.error) throw this.error;
    return this.buses.get(id) ?? [];
  }
  async arrivals(id: string): Promise<Arrival[]> {
    this.calls.push(id);
    if (this.arrivalsError) throw this.arrivalsError;
    return [{ routeId: 'r1', plate: 'p', seconds: 60, stopsLeft: 1, lowFloor: false }];
  }
  budget(operation: Operation) {
    return this.left[operation] ?? null;
  }
}

const bus = (plate: string, metres: number): BusPosition => ({
  plate,
  lat: 35.2,
  lng: 128.6 + metres / METRES_PER_LNG,
  order: Math.floor(metres / (0.01 * METRES_PER_LNG)) + 1,
});

describe('CollectorService', () => {
  let tago: FakeTago;
  let viewers: Viewers;
  let live: LiveState;
  let metrics: Metrics;
  let collector: CollectorService;
  let changes: LiveChange[];

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    tago = new FakeTago();
    viewers = new Viewers();
    live = new LiveState();
    metrics = new Metrics();
    changes = [];
    live.on((change) => changes.push(change));
    collector = new CollectorService(
      tago,
      { current: () => catalog },
      viewers,
      live,
      metrics,
      { sweepMs: 180_000, focusMs: 5_000 },
      { log() {}, warn() {}, error() {} },
    );
    collector.start();
  });

  afterEach(() => {
    collector.stop();
    vi.useRealTimers();
  });

  const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);
  const route = (id: string) => live.positions().find((positions) => positions.routeId === id);

  it('calls nothing until someone watches, and stops when they leave', async () => {
    await wait(3600);
    expect(tago.calls).toEqual([]);
    const leave = viewers.add({ routeId: 'r1', stopId: null });
    await wait(1);
    expect(tago.calls).toContain('r1');
    leave();
    leave();
    const before = tago.calls.length;
    await wait(3600);
    expect(tago.calls).toHaveLength(before);
    expect(viewers.count).toBe(0);
  });

  it('publishes every new position of a chosen route', async () => {
    viewers.add({ routeId: 'r1', stopId: null });
    for (let i = 0; i <= 12; i++) {
      tago.buses.set('r1', [bus('p', 1000 + i * 30)]);
      await wait(5);
    }
    expect(route('r1')?.buses).toEqual([{ ...bus('p', 1360), fetchedAt: route('r1')?.fetchedAt }]);
    expect(route('r1')?.fetchedAt).toBeGreaterThan(Date.now() - 6_000);
    expect(changes.filter((change) => change.type === 'positions').length).toBeGreaterThan(10);
  });

  it('keeps old positions with their old time when a call fails', async () => {
    tago.buses.set('r1', [bus('p', 1000)]);
    viewers.add({ routeId: 'r1', stopId: null });
    await wait(1);
    const before = route('r1');
    tago.error = new TagoError('positions', 'network');
    await wait(20);
    expect(route('r1')).toEqual(before);
    expect(live.status().state).toBe('live');
  });

  it('removes a bus that is no longer reported', async () => {
    tago.buses.set('r1', [bus('p', 1000), bus('q', 2000)]);
    viewers.add({ routeId: 'r1', stopId: null });
    await wait(1);
    expect(route('r1')?.buses).toHaveLength(2);
    tago.buses.set('r1', [bus('q', 2000)]);
    await wait(5);
    expect(route('r1')?.buses.map((b) => b.plate)).toEqual(['q']);
  });

  it('reports a rejected key and recovers by itself', async () => {
    tago.error = new TagoError('positions', 'key');
    viewers.add({ routeId: null, stopId: null });
    await wait(5);
    expect(live.status().state).toBe('unavailable');
    const calls = tago.calls.length;
    await wait(14 * 60);
    expect(tago.calls).toHaveLength(calls);
    tago.error = null;
    await wait(2 * 60);
    expect(live.status().state).toBe('live');
  });

  it('says so when TAGO stops answering, keeps trying, and recovers', async () => {
    tago.buses.set('r1', [bus('p', 1000)]);
    viewers.add({ routeId: 'r1', stopId: null });
    await wait(10);
    expect(live.status().state).toBe('live');
    tago.error = new TagoError('positions', 'timeout');
    await wait(9);
    expect(live.status().state).toBe('live');
    const before = tago.calls.length;
    await wait(90);
    expect(live.status().state).toBe('unavailable');
    expect(tago.calls.length).toBeGreaterThan(before + 10);
    tago.error = null;
    await wait(10);
    expect(live.status().state).toBe('live');
  });

  it('reports arrivals that do not come, without stopping positions', async () => {
    viewers.add({ routeId: 'r1', stopId: 's1' });
    await wait(2);
    expect(live.status().arrivals).toBe(true);
    tago.arrivalsError = new TagoError('arrivals', 'key');
    await wait(100);
    expect(live.status()).toMatchObject({ state: 'live', arrivals: false });
    tago.arrivalsError = null;
    await wait(40);
    expect(live.status().arrivals).toBe(true);
    tago.left.arrivals = { remaining: 0, limit: 10_000 };
    await wait(1);
    expect(live.status()).toMatchObject({ state: 'live', arrivals: false });
  });

  it('reports an empty budget and starts again after the reset', async () => {
    viewers.add({ routeId: null, stopId: null });
    await wait(5);
    tago.left.positions = { remaining: 150, limit: 10_000 };
    await wait(1);
    expect(live.status()).toEqual({
      state: 'exhausted',
      sweepMs: null,
      focusMs: null,
      arrivals: true,
    });
    tago.left.positions = { remaining: 9_999, limit: 10_000 };
    await wait(1);
    expect(live.status()).toEqual({
      state: 'live',
      sweepMs: 180_000,
      focusMs: 5_000,
      arrivals: true,
    });
    expect(changes.filter((change) => change.type === 'status')).toHaveLength(3);
  });

  it('reports the age of the oldest position while someone watches', async () => {
    tago.buses.set('r1', [bus('p', 1000)]);
    const leave = viewers.add({ routeId: null, stopId: null });
    await wait(1);
    tago.error = new TagoError('positions', 'network');
    await wait(100);
    expect(await metrics.registry.metrics()).toMatch(/bus_position_age_seconds 10[01]/);
    leave();
    await wait(1);
    expect(await metrics.registry.metrics()).toContain('bus_position_age_seconds 0');
  });

  it('publishes arrivals of a chosen stop', async () => {
    viewers.add({ routeId: null, stopId: 's2' });
    await wait(1);
    expect(live.arrivals('s2')?.arrivals).toHaveLength(1);
    expect(live.arrivals('s1')).toBeNull();
  });

  it('measures how wrong estimates over 30 seconds were', async () => {
    tago.buses.set('r2', [bus('p', 1000)]);
    tago.buses.set('r1', [bus('q', 1000)]);
    const leave = viewers.add({ routeId: 'r1', stopId: null });
    await wait(20);
    expect(await metrics.registry.metrics()).toContain('bus_estimate_error_meters_count 0');
    leave();
    await wait(100);
    tago.buses.set('r2', [bus('p', 1620)]);
    tago.buses.set('r1', []);
    viewers.add({ routeId: 'r2', stopId: null });
    await wait(1);
    const text = await metrics.registry.metrics();
    expect(text).toContain('bus_estimate_error_meters_count 1');
    expect(text).toContain('bus_estimate_error_meters_bucket{le="50"} 1');
  });

  it('does not compare a bus with one seen long ago', async () => {
    tago.buses.set('r1', [bus('p', 1000)]);
    const leave = viewers.add({ routeId: 'r1', stopId: null });
    await wait(1);
    leave();
    await wait(3600);
    tago.buses.set('r1', [bus('p', 3000)]);
    viewers.add({ routeId: 'r1', stopId: null });
    await wait(1);
    expect(await metrics.registry.metrics()).toContain('bus_estimate_error_meters_count 0');
  });
});
