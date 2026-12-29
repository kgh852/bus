import type { Catalog, LiveStatus, RoutePositions, Snapshot } from '@bus/shared';

export const METRES_PER_LNG = 111_195 * Math.cos((35.2 * Math.PI) / 180);
export const east = (metres: number) => ({ lat: 35.2, lng: 128.6 + metres / METRES_PER_LNG });

const stops = [0, 1, 2, 3, 4, 5].map((i) => ({
  id: `s${i}`,
  name: `정류장 ${i}`,
  number: `31280${i}`,
  ...east(i * 1000),
}));

export const catalog = (version = 'v1'): Catalog => ({
  version,
  stops,
  routes: ['r1', 'r2'].map((id, i) => ({
    id,
    name: String(100 + i),
    type: '일반버스',
    startName: '월영',
    endName: '대방',
    stops: stops.map((stop, n) => ({ stopId: stop.id, order: n + 1, direction: 0 })),
  })),
});

export const LIVE: LiveStatus = { state: 'live', sweepMs: 180_000, focusMs: 5_000, arrivals: true };

export const positions = (routeId: string, metres: number, fetchedAt: number): RoutePositions => ({
  routeId,
  fetchedAt,
  buses: [
    {
      plate: `경남${routeId}`,
      ...east(metres),
      order: Math.floor(metres / 1000) + 1,
      fetchedAt,
    },
  ],
});

export const snapshot = (more: Partial<Snapshot> = {}): Snapshot => ({
  catalogVersion: 'v1',
  now: Date.now(),
  positions: [],
  arrivals: null,
  status: LIVE,
  ...more,
});

export class FakeEventSource {
  static all: FakeEventSource[] = [];
  static get open() {
    return FakeEventSource.all.filter((source) => source.readyState !== 2);
  }
  readyState = 1;
  onerror: (() => void) | null = null;
  private readonly listeners = new Map<string, (event: { data: string }) => void>();
  constructor(readonly url: string) {
    FakeEventSource.all.push(this);
  }
  addEventListener(type: string, listener: (event: { data: string }) => void) {
    this.listeners.set(type, listener);
  }
  close() {
    this.readyState = 2;
  }
  send(type: string, data: unknown) {
    this.listeners.get(type)?.({ data: JSON.stringify(data) });
  }
  fail(readyState: number) {
    this.readyState = readyState;
    this.onerror?.();
  }
}
