import type { Catalog, Stop } from '@bus/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Readiness } from '../ops/readiness.js';
import { TagoError } from '../tago/tago.client.js';
import { createCatalog } from './catalog.js';
import { CatalogService, msUntilRefresh, type CatalogSource } from './catalog.service.js';

const silent = { log() {}, warn() {}, error() {} };
const stop = (id: string): Stop => ({ id, name: id, number: null, lat: 35.2, lng: 128.6 });

class MemoryStore {
  saved: Catalog | null = null;
  down = false;
  async load() {
    if (this.down) throw new Error('down');
    return this.saved;
  }
  async replace(catalog: Catalog) {
    if (this.down) throw new Error('down');
    this.saved = catalog;
  }
}

class FakeTago implements CatalogSource {
  ids = Array.from({ length: 20 }, (_, i) => `r${i}`);
  broken = new Set<string>();
  extra = '';
  calls = 0;
  async routes() {
    this.calls++;
    if (this.broken.has('routes')) throw new TagoError('routes', 'timeout');
    return this.ids.map((id) => ({ id, name: id, type: '', startName: '', endName: '' }));
  }
  async routeStops(id: string) {
    this.calls++;
    if (this.broken.has(id)) throw new TagoError('routeStops', 'network');
    const ids = [`${id}-a`, `${id}-b${this.extra}`];
    return {
      stops: ids.map(stop),
      order: ids.map((stopId, i) => ({ stopId, order: i + 1, direction: 0 as const })),
    };
  }
}

describe('CatalogService', () => {
  let store: MemoryStore;
  let tago: FakeTago;
  let readiness: Readiness;
  let service: CatalogService;

  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse('2026-12-29T03:00:00+09:00') });
    store = new MemoryStore();
    tago = new FakeTago();
    readiness = new Readiness();
    service = new CatalogService(tago, store, readiness, silent);
  });

  afterEach(() => {
    service.stop();
    vi.useRealTimers();
  });

  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it('loads from TAGO when nothing is stored, and is ready only then', async () => {
    tago.broken.add('routes');
    service.start();
    await wait(1_000);
    expect(readiness.ok).toBe(false);
    expect(service.current()).toBeNull();
    tago.broken.clear();
    await wait(60_000);
    expect(readiness.ok).toBe(true);
    expect(service.current()?.routes).toHaveLength(20);
    expect(store.saved).toEqual(service.current());
    expect(service.hasRoute('r3')).toBe(true);
    expect(service.hasRoute('r99')).toBe(false);
    expect(service.hasStop('r3-a')).toBe(true);
  });

  it('starts from stored rows without calling TAGO', async () => {
    store.saved = createCatalog([], [stop('s')]);
    service.start();
    await wait(0);
    expect(readiness.ok).toBe(true);
    expect(tago.calls).toBe(0);
  });

  it('waits for the database', async () => {
    store.down = true;
    service.start();
    await wait(10_000);
    expect(readiness.ok).toBe(false);
    store.down = false;
    store.saved = createCatalog([], [stop('s')]);
    await wait(2_000);
    expect(readiness.ok).toBe(true);
  });

  it('refreshes at four in the morning, every day', async () => {
    service.start();
    await wait(1_000);
    expect(tago.calls).toBe(21);
    await wait(60 * 60_000);
    expect(tago.calls).toBe(42);
    await wait(24 * 3_600_000);
    expect(tago.calls).toBe(63);
  });

  it('tries a failed refresh again, less and less often, until it works', async () => {
    service.start();
    await wait(1_000);
    tago.broken.add('routes');
    tago.calls = 0;
    await wait(60 * 60_000);
    expect(tago.calls).toBe(1);
    await wait(60_000);
    expect(tago.calls).toBe(2);
    await wait(60_000);
    expect(tago.calls).toBe(2);
    await wait(60_000);
    expect(tago.calls).toBe(3);
    await wait(24 * 3_600_000);
    expect(tago.calls).toBeLessThan(35);
    tago.broken.clear();
    tago.extra = '-moved';
    await wait(60 * 60_000);
    expect(service.hasStop('r1-b-moved')).toBe(true);
    tago.calls = 0;
    await wait(24 * 3_600_000);
    expect(tago.calls).toBe(21);
  });

  it('keeps the earlier stops of a route that failed', async () => {
    await service.refresh();
    tago.extra = '-moved';
    tago.broken.add('r1').add('r2');
    await service.refresh();
    expect(service.hasStop('r1-b')).toBe(true);
    expect(service.hasStop('r3-b-moved')).toBe(true);
    expect(service.hasStop('r3-b')).toBe(false);
  });

  it('keeps the whole old catalog when more than a tenth failed', async () => {
    await service.refresh();
    const old = service.current();
    tago.extra = '-moved';
    tago.broken.add('r1').add('r2').add('r3');
    await expect(service.refresh()).rejects.toThrow('3 of 20 routes');
    expect(service.current()).toBe(old);
  });

  it('keeps the old catalog when the route list is empty or cannot be stored', async () => {
    await service.refresh();
    const old = service.current();
    tago.ids = [];
    await expect(service.refresh()).rejects.toThrow('no routes');
    tago.ids = ['r1'];
    store.down = true;
    await expect(service.refresh()).rejects.toThrow('down');
    expect(service.current()).toBe(old);
  });
});

describe('msUntilRefresh', () => {
  it.each([
    ['2026-12-29T03:59:00+09:00', 60_000],
    ['2026-12-29T04:00:00+09:00', 86_400_000],
    ['2026-12-29T12:00:00+09:00', 16 * 3_600_000],
  ])('from %s', (now, expected) => {
    expect(msUntilRefresh(Date.parse(now))).toBe(expected);
  });
});
