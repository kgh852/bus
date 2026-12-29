import type { Catalog } from '@bus/shared';
import { type CatalogIndex, indexCatalog } from './catalog.js';
import { emptyView, type LiveView, openLive, type Selection, type SourceType } from './live.js';

export interface BusState {
  index: CatalogIndex | null;
  view: LiveView;
  selection: Selection;
}

const FIRST_RETRY_MS = 5_000;
const LONGEST_RETRY_MS = 60_000;

export class BusStore {
  state: BusState = {
    index: null,
    view: emptyView(),
    selection: { routeId: null, stopId: null },
  };
  private readonly listeners = new Set<() => void>();
  private closeLive: (() => void) | null = null;
  private wantedVersion: string | null = null;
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
    this.connect();
  }

  stop(): void {
    clearTimeout(this.retry);
    this.closeLive?.();
    this.closeLive = null;
  }

  private connect(): void {
    this.closeLive?.();
    this.closeLive = openLive(
      this.state.selection,
      this.state.view,
      (view) => this.takeView(view),
      this.SourceClass,
    );
  }

  private takeView(view: LiveView): void {
    this.change({ view });
    const { index } = this.state;
    const version = view.catalogVersion;
    if (!index || !version || version === index.version || version === this.wantedVersion) return;
    this.wantedVersion = version;
    void this.refreshCatalog(FIRST_RETRY_MS);
  }

  private async refreshCatalog(retryMs: number): Promise<void> {
    clearTimeout(this.retry);
    try {
      this.change({ index: indexCatalog(await this.loadCatalog()) });
    } catch {
      this.retry = setTimeout(
        () => void this.refreshCatalog(Math.min(retryMs * 2, LONGEST_RETRY_MS)),
        retryMs,
      );
    }
  }

  private change(more: Partial<BusState>): void {
    this.state = { ...this.state, ...more };
    for (const listener of this.listeners) listener();
  }
}
