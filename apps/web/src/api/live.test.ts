import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeEventSource, LIVE, positions, snapshot } from '../testing.js';
import { emptyView, type LiveView, openLive } from './live.js';

let view: LiveView;
let close: () => void;
const source = () => {
  const last = FakeEventSource.all.at(-1);
  if (!last) throw new Error('no stream');
  return last;
};
const start = (selection = { routeId: null as string | null, stopId: null as string | null }) => {
  view = emptyView();
  close = openLive(selection, view, (next) => (view = next), FakeEventSource);
};

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  FakeEventSource.all = [];
});
afterEach(() => {
  close();
  vi.useRealTimers();
});

it('asks for the chosen route and stop', () => {
  start({ routeId: 'r1', stopId: null });
  expect(source().url).toBe('/api/live?route=r1');
  close();
  start({ routeId: 'r1', stopId: 's 1' });
  expect(source().url).toBe('/api/live?route=r1&stop=s+1');
  close();
  start();
  expect(source().url).toBe('/api/live');
});

it('replaces everything with a snapshot and then updates route by route', () => {
  start();
  const now = Date.now();
  source().send('snapshot', snapshot({ positions: [positions('r1', 100, now)] }));
  expect([...view.positions.keys()]).toEqual(['r1']);
  expect(view.connected).toBe(true);
  source().send('positions', positions('r2', 100, now));
  expect([...view.positions.keys()]).toEqual(['r1', 'r2']);
  source().send('status', { ...LIVE, state: 'exhausted' });
  expect(view.status?.state).toBe('exhausted');
  source().send('arrivals', { stopId: 's1', fetchedAt: now, arrivals: [] });
  expect(view.arrivals?.stopId).toBe('s1');
  source().send('snapshot', snapshot({ catalogVersion: 'v2' }));
  expect(view.positions.size).toBe(0);
  expect(view.arrivals).toBeNull();
  expect(view.catalogVersion).toBe('v2');
});

it('learns how wrong the clock of the browser is', () => {
  start();
  source().send('snapshot', snapshot({ now: Date.now() - 600_000 }));
  expect(view.clockOffset).toBe(-600_000);
});

it('lets the browser reconnect after a dropped connection', () => {
  start();
  source().send('snapshot', snapshot());
  source().fail(0);
  expect(view.connected).toBe(false);
  vi.advanceTimersByTime(60_000);
  expect(FakeEventSource.all).toHaveLength(1);
  source().send('snapshot', snapshot());
  expect(view.connected).toBe(true);
});

it('opens a new stream after a refusal, waiting longer each time', () => {
  start();
  const opened: number[] = [];
  for (const wait of [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]) {
    source().fail(2);
    vi.advanceTimersByTime(wait - 1);
    opened.push(FakeEventSource.all.length);
    vi.advanceTimersByTime(1);
    opened.push(FakeEventSource.all.length);
  }
  expect(opened).toEqual([1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7]);
  source().send('snapshot', snapshot());
  source().fail(2);
  vi.advanceTimersByTime(5_000);
  expect(FakeEventSource.all).toHaveLength(8);
});

it('does nothing after closing', () => {
  start();
  const old = source();
  old.fail(2);
  close();
  vi.advanceTimersByTime(60_000);
  old.send('snapshot', snapshot({ catalogVersion: 'late' }));
  expect(view.catalogVersion).not.toBe('late');
  expect(FakeEventSource.all).toHaveLength(1);
});

it('opens a new stream when nothing has come for 50 seconds', () => {
  start();
  source().send('snapshot', snapshot());
  vi.advanceTimersByTime(40_000);
  source().send('beat', 0);
  vi.advanceTimersByTime(49_999);
  expect(FakeEventSource.all).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(view.connected).toBe(false);
  expect(FakeEventSource.open).toHaveLength(0);
  vi.advanceTimersByTime(5_000);
  expect(FakeEventSource.open).toHaveLength(1);
});
