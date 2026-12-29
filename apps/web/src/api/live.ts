import type { LiveStatus, RoutePositions, Snapshot, StopArrivals } from '@bus/shared';

export interface Selection {
  routeId: string | null;
  stopId: string | null;
}

export interface LiveView {
  catalogVersion: string | null;
  positions: Map<string, RoutePositions>;
  arrivals: StopArrivals | null;
  status: LiveStatus | null;
  clockOffset: number;
  connected: boolean;
}

export interface Source {
  readonly readyState: number;
  onerror: ((event: Event) => unknown) | (() => void) | null;
  addEventListener(type: string, listener: (event: { data: string }) => void): void;
  close(): void;
}

export type SourceType = new (url: string) => Source;

const CLOSED = 2;
const SILENCE_MS = 50_000;
const FIRST_RETRY_MS = 5_000;
const LONGEST_RETRY_MS = 60_000;

export function emptyView(): LiveView {
  return {
    catalogVersion: null,
    positions: new Map(),
    arrivals: null,
    status: null,
    clockOffset: 0,
    connected: false,
  };
}

export function openLive(
  selection: Selection,
  initial: LiveView,
  onChange: (view: LiveView) => void,
  SourceClass: SourceType,
  onRefused: () => void = () => {},
): () => void {
  let view = initial;
  let source: Source | undefined;
  let retryMs = FIRST_RETRY_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const change = (more: Partial<LiveView>) => {
    if (closed) return;
    view = { ...view, ...more };
    onChange(view);
  };

  const openLater = () => {
    timer = setTimeout(open, retryMs);
    retryMs = Math.min(retryMs * 2, LONGEST_RETRY_MS);
  };

  const heard = (from: Source) => {
    clearTimeout(silence);
    if (closed) return;
    silence = setTimeout(() => {
      from.close();
      change({ connected: false });
      openLater();
    }, SILENCE_MS);
  };

  const open = () => {
    const current = new SourceClass(liveUrl(selection));
    source = current;
    const listen = <T>(type: string, take: (data: T) => void) =>
      current.addEventListener(type, (event) => {
        heard(current);
        take(JSON.parse(event.data) as T);
      });
    heard(current);
    listen('beat', () => {});

    listen<Snapshot>('snapshot', (data) => {
      retryMs = FIRST_RETRY_MS;
      change({
        catalogVersion: data.catalogVersion,
        positions: new Map(data.positions.map((route) => [route.routeId, route])),
        arrivals: data.arrivals,
        status: data.status,
        clockOffset: data.now - Date.now(),
        connected: true,
      });
    });
    listen<RoutePositions>('positions', (data) =>
      change({ positions: new Map(view.positions).set(data.routeId, data) }),
    );
    listen<StopArrivals>('arrivals', (arrivals) => change({ arrivals }));
    listen<LiveStatus>('status', (status) => change({ status }));

    current.onerror = () => {
      if (closed) return;
      clearTimeout(silence);
      change({ connected: false });
      if (current.readyState !== CLOSED) return;
      openLater();
      onRefused();
    };
  };

  open();
  return () => {
    closed = true;
    clearTimeout(timer);
    clearTimeout(silence);
    source?.close();
  };
}

function liveUrl({ routeId, stopId }: Selection): string {
  const query = new URLSearchParams();
  if (routeId) query.set('route', routeId);
  if (stopId) query.set('stop', stopId);
  return query.size > 0 ? `/api/live?${query}` : '/api/live';
}
