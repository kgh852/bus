import type { Catalog, Route, RouteStop, Stop } from '@bus/shared';
import type { Readiness } from '../ops/readiness.js';
import type { RouteSummary } from '../tago/parse.js';
import { createCatalog } from './catalog.js';

export interface CatalogSource {
  routes(): Promise<RouteSummary[]>;
  routeStops(routeId: string): Promise<{ stops: Stop[]; order: RouteStop[] }>;
}

export interface CatalogStorage {
  load(): Promise<Catalog | null>;
  replace(catalog: Catalog): Promise<void>;
}

export interface Log {
  log(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

interface RouteDetail {
  route: Route;
  stops: Stop[];
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const REFRESH_HOUR_UTC = 19;
const FIRST_RETRY_MS = MINUTE;
const LONGEST_RETRY_MS = HOUR;
const DATABASE_RETRY_MS = 2_000;
const FETCHES_AT_ONCE = 2;
const MOST_FAILURES = 0.1;
const FEWEST_STOPS = 2;

export class CatalogService {
  private catalog: Catalog | null = null;
  private routes = new Map<string, Route>();
  private stops = new Map<string, Stop>();
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly source: CatalogSource,
    private readonly store: CatalogStorage,
    private readonly readiness: Readiness,
    private readonly log: Log,
  ) {}

  current(): Catalog | null {
    return this.catalog;
  }

  hasRoute(id: string): boolean {
    return this.routes.has(id);
  }

  hasStop(id: string): boolean {
    return this.stops.has(id);
  }

  start(): void {
    void this.loadStored();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  async refresh(): Promise<void> {
    const summaries = await this.source.routes();
    if (summaries.length === 0) throw new Error('tago returned no routes');
    const { details, failed } = await this.fetchDetails(summaries);
    if (failed > summaries.length * MOST_FAILURES) {
      throw new Error(`stops of ${failed} of ${summaries.length} routes could not be read`);
    }
    const drawable = details.filter(({ route }) => route.stops.length >= FEWEST_STOPS);
    const stops = new Map(
      drawable.flatMap((detail) => detail.stops.map((stop) => [stop.id, stop])),
    );
    const catalog = createCatalog(
      drawable.map((detail) => detail.route),
      [...stops.values()],
    );
    await this.store.replace(catalog);
    this.use(catalog);
    this.log.log(
      `catalog has ${catalog.routes.length} routes, ${failed} kept from before or left out`,
    );
  }

  private async loadStored(): Promise<void> {
    try {
      const stored = await this.store.load();
      if (stored) this.becomeReady(stored);
      else await this.loadFirst(FIRST_RETRY_MS);
    } catch (error) {
      this.log.error(`catalog database is not available: ${(error as Error).message}`);
      this.later(DATABASE_RETRY_MS, () => this.loadStored());
    }
  }

  private async loadFirst(retryMs: number): Promise<void> {
    try {
      await this.refresh();
      this.becomeReady(this.catalog as Catalog);
    } catch (error) {
      this.log.error(`first catalog load failed: ${(error as Error).message}`);
      this.later(retryMs, () => this.loadFirst(longer(retryMs)));
    }
  }

  private becomeReady(catalog: Catalog): void {
    this.use(catalog);
    this.readiness.setReady();
    this.scheduleRefresh();
  }

  private scheduleRefresh(): void {
    this.later(msUntilRefresh(Date.now()), () => this.refreshOrRetry(FIRST_RETRY_MS));
  }

  private async refreshOrRetry(retryMs: number): Promise<void> {
    try {
      await this.refresh();
      this.scheduleRefresh();
    } catch (error) {
      this.log.error(`catalog refresh failed, keeping the old one: ${(error as Error).message}`);
      this.later(retryMs, () => this.refreshOrRetry(longer(retryMs)));
    }
  }

  private later(ms: number, job: () => Promise<void>): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => void job(), ms);
  }

  private use(catalog: Catalog): void {
    this.catalog = catalog;
    this.routes = new Map(catalog.routes.map((route) => [route.id, route]));
    this.stops = new Map(catalog.stops.map((stop) => [stop.id, stop]));
  }

  private async fetchDetails(
    summaries: RouteSummary[],
  ): Promise<{ details: RouteDetail[]; failed: number }> {
    const details: RouteDetail[] = [];
    const queue = [...summaries];
    let failed = 0;
    const worker = async () => {
      for (let summary = queue.shift(); summary; summary = queue.shift()) {
        const detail = await this.fetchDetail(summary).catch(() => null);
        if (!detail) failed++;
        const usable = detail ?? this.earlierDetail(summary);
        if (usable) details.push(usable);
      }
    };
    await Promise.all(Array.from({ length: FETCHES_AT_ONCE }, worker));
    return { details, failed };
  }

  private async fetchDetail(summary: RouteSummary): Promise<RouteDetail> {
    const { stops, order } = await this.source.routeStops(summary.id);
    const sorted = order.toSorted((a, b) => a.order - b.order);
    return { route: { ...summary, stops: sorted }, stops };
  }

  private earlierDetail(summary: RouteSummary): RouteDetail | null {
    const earlier = this.routes.get(summary.id);
    if (!earlier) return null;
    const stops = earlier.stops.flatMap(({ stopId }) => this.stops.get(stopId) ?? []);
    return { route: { ...summary, stops: earlier.stops }, stops };
  }
}

function longer(retryMs: number): number {
  return Math.min(retryMs * 2, LONGEST_RETRY_MS);
}

export function msUntilRefresh(now: number): number {
  const today = Math.floor(now / DAY) * DAY + REFRESH_HOUR_UTC * HOUR;
  return today > now ? today - now : today + DAY - now;
}
