import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { catalog, FakeEventSource, snapshot } from '../testing.js';
import { BusStore } from './store.js';

let version: string;
let loads: number;
let failing: boolean;
let store: BusStore;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  FakeEventSource.all = [];
  version = 'v1';
  loads = 0;
  failing = false;
  store = new BusStore(async () => {
    loads++;
    if (failing) throw new Error('offline');
    return catalog(version);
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
