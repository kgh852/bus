import {
  type Arrival,
  buildPath,
  type BusPosition,
  type Catalog,
  distance,
  estimate,
  type Fix,
  type RoutePath,
} from '@bus/shared';
import type { Log } from '../catalog/catalog.service.js';
import type { LiveState } from '../live/live.state.js';
import type { Viewers } from '../live/viewers.js';
import type { Metrics } from '../ops/metrics.js';
import { type Budget, type Operation, TagoError } from '../tago/tago.client.js';
import { arrivalInterval, type PositionIntervals, positionIntervals } from './intervals.js';
import { type Job, nextJob, type ScheduleState, started } from './schedule.js';

export interface LiveSource {
  positions(routeId: string): Promise<BusPosition[]>;
  arrivals(stopId: string): Promise<Arrival[]>;
  budget(operation: Operation): Budget | null;
}

const TICK_MS = 100;
const SHORTEST_GAP_MS = 30_000;
const LONGEST_GAP_MS = 10 * 60_000;
const FAILURES = 2;
const FAILING_MS = 30_000;

interface Trouble {
  failures: number;
  since: number;
}

export class CollectorService {
  private readonly state: ScheduleState = {
    routes: new Map(),
    stops: new Map(),
    inFlight: new Set(),
    watching: false,
    focus: [],
    stopIds: [],
    position: null,
    arrivalsMs: null,
    blocked: false,
    sweptAt: null,
    focusedAt: null,
    arrivedAt: null,
  };
  private readonly trouble = new Map<Job['kind'], Trouble>();
  private paths = new Map<string, RoutePath>();
  private catalogVersion = '';
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly source: LiveSource,
    private readonly catalog: { current(): Catalog | null },
    private readonly viewers: Viewers,
    private readonly live: LiveState,
    private readonly metrics: Metrics,
    private readonly intervals: PositionIntervals,
    private readonly log: Log,
  ) {}

  start(): void {
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  private tick(): void {
    this.followCatalog();
    this.followViewers();
    this.followBudget();
    const now = Date.now();
    this.metrics.positionAge.set(this.state.watching ? this.oldestAge(now) / 1000 : 0);
    for (let job = nextJob(this.state, now); job; job = nextJob(this.state, now)) {
      started(this.state, job, now);
      void this.run(job);
    }
  }

  private followCatalog(): void {
    const catalog = this.catalog.current();
    if (!catalog || catalog.version === this.catalogVersion) return;
    this.catalogVersion = catalog.version;
    const stops = new Map(catalog.stops.map((stop) => [stop.id, stop]));
    this.paths = new Map(catalog.routes.map((route) => [route.id, buildPath(route, stops)]));
    for (const id of this.state.routes.keys()) {
      if (!this.paths.has(id)) this.state.routes.delete(id);
    }
    for (const id of this.paths.keys()) {
      if (!this.state.routes.has(id)) {
        this.state.routes.set(id, { attemptedAt: null, buses: null });
      }
    }
    this.live.removeRoutesExcept((id) => this.paths.has(id));
  }

  private followViewers(): void {
    this.state.watching = this.viewers.count > 0;
    this.state.focus = this.viewers.routes();
    this.state.stopIds = this.viewers.stops();
    this.metrics.viewers.set(this.viewers.count);
  }

  private followBudget(): void {
    const { sweepMs, focusMs } = this.intervals;
    const position = positionIntervals(this.source.budget('positions'), sweepMs, focusMs);
    this.state.position = position;
    this.state.arrivalsMs = arrivalInterval(this.source.budget('arrivals'));
    const unavailable = this.state.blocked || this.failing('positions');
    this.live.setStatus({
      state: unavailable ? 'unavailable' : position ? 'live' : 'exhausted',
      sweepMs: position?.sweepMs ?? null,
      focusMs: position?.focusMs ?? null,
      arrivals: !this.state.blocked && this.state.arrivalsMs !== null && !this.failing('arrivals'),
    });
  }

  private failing(kind: Job['kind']): boolean {
    const trouble = this.trouble.get(kind);
    if (!trouble) return false;
    return trouble.failures >= FAILURES && Date.now() - trouble.since >= FAILING_MS;
  }

  private oldestAge(now: number): number {
    const shown = this.live.positions().filter((route) => route.buses.length > 0);
    return shown.reduce((oldest, route) => Math.max(oldest, now - route.fetchedAt), 0);
  }

  private async run(job: Job): Promise<void> {
    try {
      if (job.kind === 'positions') await this.fetchPositions(job.id);
      else await this.fetchArrivals(job.id);
      this.trouble.delete(job.kind);
      if (job.kind === 'positions') this.state.blocked = false;
    } catch (error) {
      this.failed(job.kind, error);
    } finally {
      this.state.inFlight.delete(job.id);
    }
  }

  private failed(kind: Job['kind'], error: unknown): void {
    const { failures, since } = this.trouble.get(kind) ?? { failures: 0, since: Date.now() };
    this.trouble.set(kind, { failures: failures + 1, since });
    if (!(error instanceof TagoError)) {
      this.log.error(`collector failed: ${(error as Error).message}`);
      return;
    }
    if (error.kind !== 'key') return;
    if (kind === 'arrivals') {
      if (failures === 0) this.log.error('tago rejects the key for arrivals');
      return;
    }
    if (!this.state.blocked) this.log.error('tago rejects the key, collection stopped');
    this.state.blocked = true;
  }

  private async fetchPositions(routeId: string): Promise<void> {
    const positions = await this.source.positions(routeId);
    const route = this.state.routes.get(routeId);
    const path = this.paths.get(routeId);
    if (!route || !path) return;
    const fetchedAt = Date.now();
    const buses = positions.map((position) => ({ ...position, fetchedAt }));
    this.measureEstimates(path, this.live.route(routeId)?.buses ?? [], buses);
    route.buses = buses.length;
    this.live.setPositions({ routeId, fetchedAt, buses });
  }

  private measureEstimates(path: RoutePath, earlier: Fix[], later: Fix[]): void {
    const last = new Map(earlier.map((fix) => [fix.plate, fix]));
    for (const fix of later) {
      const before = last.get(fix.plate);
      const age = before ? fix.fetchedAt - before.fetchedAt : 0;
      if (!before || age < SHORTEST_GAP_MS || age > LONGEST_GAP_MS) continue;
      const guess = estimate(path, before, fix.fetchedAt, this.intervals.sweepMs);
      this.metrics.estimateError.observe(distance(guess, fix));
    }
  }

  private async fetchArrivals(stopId: string): Promise<void> {
    const arrivals = await this.source.arrivals(stopId);
    this.live.setArrivals({ stopId, fetchedAt: Date.now(), arrivals });
  }
}
