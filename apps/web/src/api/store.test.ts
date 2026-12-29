import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { catalog, FakeEventSource, positions, snapshot } from '../testing.js';
import { BusStore } from './store.js';

let version: string;
let loads: number;
let failing: boolean;
let gone: string | null;
let store: BusStore;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  FakeEventSource.all = [];
  version = 'v1';
  loads = 0;
  failing = false;
  gone = null;
  store = new BusStore(async () => {
    loads++;
    if (failing) throw new Error('offline');
    const loaded = catalog(version);
    return { ...loaded, routes: loaded.routes.filter((route) => route.id !== gone) };
  }, FakeEventSource);
});
afterEach(() => {
  store.stop();
  vi.useRealTimers();
});

const settle = () => vi.advanceTimersByTimeAsync(0);

it('loads the catalog, opens a stream and tells listeners', async () => {
  const told = vi.fn();
  store.subscribe(told);
  store.start();
  await settle();
  expect(store.state.index?.routes.get('r1')?.name).toBe('100');
  expect(FakeEventSource.open).toHaveLength(1);
  FakeEventSource.all[0]?.send('snapshot', snapshot());
  expect(store.state.view.connected).toBe(true);
  expect(told).toHaveBeenCalled();
});

it('loads the catalog again when the server has a newer one', async () => {
  store.start();
  await settle();
  version = 'v2';
  FakeEventSource.all[0]?.send('snapshot', snapshot({ catalogVersion: 'v2' }));
  await settle();
  expect(store.state.index?.version).toBe('v2');
  expect(loads).toBe(2);
});

it('does not load again and again while the server answers with an old catalog', async () => {
  store.start();
  await settle();
  for (let i = 0; i < 5; i++) {
    FakeEventSource.all[0]?.send('snapshot', snapshot({ catalogVersion: 'v2' }));
    await settle();
  }
  expect(loads).toBeLessThanOrEqual(2);
});

it('tries again when the catalog cannot be loaded', async () => {
  failing = true;
  store.start();
  await settle();
  expect(store.state.index).toBeNull();
  failing = false;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(store.state.index).not.toBeNull();
});

const choose = (routeId: string | null, stopId: string | null = null) =>
  store.select({ routeId, stopId });

it('opens the stream only with a catalog and drops unknown choices from the address', async () => {
  failing = true;
  choose('gone', 's1');
  store.start();
  await settle();
  expect(FakeEventSource.all).toHaveLength(0);
  failing = false;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(FakeEventSource.open.map((source) => source.url)).toEqual(['/api/live?stop=s1']);
  expect(store.state.selection).toEqual({ routeId: null, stopId: 's1' });
});

it('keeps one stream for the last of many quick choices', async () => {
  store.start();
  await settle();
  for (const id of ['r1', 'r2', 'r1', 'r2', 'r1']) {
    choose(id);
    await vi.advanceTimersByTimeAsync(100);
  }
  expect(store.state.selection.routeId).toBe('r1');
  await vi.advanceTimersByTimeAsync(200);
  expect(FakeEventSource.all).toHaveLength(2);
  expect(FakeEventSource.open.map((source) => source.url)).toEqual(['/api/live?route=r1']);
});

it('keeps the buses on the map while the stream changes', async () => {
  store.start();
  await settle();
  FakeEventSource.all[0]?.send(
    'snapshot',
    snapshot({ positions: [positions('r1', 100, Date.now())] }),
  );
  choose('r1');
  await vi.advanceTimersByTimeAsync(200);
  expect(store.state.view.positions.size).toBe(1);
});

it('has no open stream while paused, whatever is chosen', async () => {
  store.start();
  await settle();
  store.pause();
  expect(store.state.paused).toBe(true);
  expect(FakeEventSource.open).toHaveLength(0);
  choose('r1');
  await vi.advanceTimersByTimeAsync(1_000);
  expect(FakeEventSource.open).toHaveLength(0);
  store.resume();
  expect(FakeEventSource.open.map((source) => source.url)).toEqual(['/api/live?route=r1']);
  store.resume();
  expect(FakeEventSource.open).toHaveLength(1);
});

it('stays paused when the catalog arrives late', async () => {
  store.start();
  store.pause();
  await settle();
  expect(FakeEventSource.open).toHaveLength(0);
});

it('ignores an unknown choice once the catalog is there', async () => {
  store.start();
  await settle();
  choose('gone', 's1');
  expect(store.state.selection).toEqual({ routeId: null, stopId: 's1' });
});

it('forgets the arrivals of the stop chosen before', async () => {
  store.start();
  await settle();
  choose(null, 's1');
  await vi.advanceTimersByTimeAsync(200);
  const arrivals = { stopId: 's1', fetchedAt: Date.now(), arrivals: [] };
  FakeEventSource.open[0]?.send('snapshot', snapshot({ arrivals }));
  expect(store.state.view.arrivals).toEqual(arrivals);
  choose(null, 's2');
  expect(store.state.view.arrivals).toBeNull();
  FakeEventSource.open[0]?.send('positions', positions('r1', 0, Date.now()));
  expect(store.state.view.arrivals).toBeNull();
  await vi.advanceTimersByTimeAsync(200);
  expect(store.state.view.arrivals).toBeNull();
});

it('leaves a route that is gone from the catalog instead of asking for it forever', async () => {
  store.start();
  await settle();
  choose('r1');
  await vi.advanceTimersByTimeAsync(200);
  version = 'v2';
  gone = 'r1';
  FakeEventSource.open[0]?.fail(2);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(store.state.selection.routeId).toBeNull();
  expect(FakeEventSource.open.map((source) => source.url)).toEqual(['/api/live']);
});
