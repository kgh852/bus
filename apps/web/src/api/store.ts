import type { Catalog } from '@bus/shared';
import { type CatalogIndex, indexCatalog } from './catalog.js';
import { emptyView, type LiveView, openLive, type Selection, type SourceType } from './live.js';

export interface BusState {
  index: CatalogIndex | null;
  view: LiveView;
  selection: Selection;
  paused: boolean;
}

const CHOICE_SETTLES_MS = 200;
const FIRST_RETRY_MS = 5_000;
const LONGEST_RETRY_MS = 60_000;

export class BusStore {
  state: BusState = {
    index: null,
    view: emptyView(),
    selection: { routeId: null, stopId: null },
    paused: false,
  };
  private readonly listeners = new Set<() => void>();
  private closeLive: (() => void) | null = null;
  private wantedVersion: string | null = null;
  private choice: ReturnType<typeof setTimeout> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly loadCatalog: () => Promise<Catalog>,
    private readonly SourceClass: SourceType,
  ) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  readonly read = (): BusState => this.state;

  start(): void {
    void this.refreshCatalog(FIRST_RETRY_MS);
  }

  stop(): void {
    clearTimeout(this.retry);
    this.disconnect();
  }

  select(wanted: Selection): void {
    const { routeId, stopId } = this.state.selection;
    const selection = this.state.index ? known(wanted, this.state.index) : wanted;
    if (selection.routeId === routeId && selection.stopId === stopId) return;
    const { view } = this.state;
    const arrivals = selection.stopId === stopId ? view.arrivals : null;
    this.change({ selection, view: { ...view, arrivals } });
    clearTimeout(this.choice);
    this.choice = setTimeout(() => this.connect(), CHOICE_SETTLES_MS);
  }

  pause(): void {
    this.change({ paused: true });
    this.disconnect();
  }

  resume(): void {
    if (!this.state.paused) return;
    this.change({ paused: false });
    this.connect();
  }

  private disconnect(): void {
    clearTimeout(this.choice);
    this.closeLive?.();
    this.closeLive = null;
  }

  private connect(): void {
    this.disconnect();
    if (this.state.paused || !this.state.index) return;
    this.closeLive = openLive(
      this.state.selection,
      this.state.view,
      (view) => this.takeView(view),
      this.SourceClass,
      () => void this.refreshCatalog(FIRST_RETRY_MS),
    );
  }

  private takeView(view: LiveView): void {
    const { index, selection } = this.state;
    const arrivals = view.arrivals?.stopId === selection.stopId ? view.arrivals : null;
    this.change({ view: { ...view, arrivals } });
    const version = view.catalogVersion;
    if (!index || !version || version === index.version || version === this.wantedVersion) return;
    this.wantedVersion = version;
    void this.refreshCatalog(FIRST_RETRY_MS);
  }

  private async refreshCatalog(retryMs: number): Promise<void> {
    clearTimeout(this.retry);
    try {
      this.useCatalog(indexCatalog(await this.loadCatalog()));
    } catch {
      this.retry = setTimeout(
        () => void this.refreshCatalog(Math.min(retryMs * 2, LONGEST_RETRY_MS)),
        retryMs,
      );
    }
  }

  private useCatalog(index: CatalogIndex): void {
    const { routeId, stopId } = this.state.selection;
    const selection = known(this.state.selection, index);
    const dropped = selection.routeId !== routeId || selection.stopId !== stopId;
    this.change({ index, selection });
    if (dropped || !this.closeLive) this.connect();
  }

  private change(more: Partial<BusState>): void {
    this.state = { ...this.state, ...more };
    for (const listener of this.listeners) listener();
  }
}

function known({ routeId, stopId }: Selection, index: CatalogIndex): Selection {
  return {
    routeId: routeId && index.routes.has(routeId) ? routeId : null,
    stopId: stopId && index.stops.has(stopId) ? stopId : null,
  };
}
