import type { PositionIntervals } from './intervals.js';

export interface RouteRecord {
  attemptedAt: number | null;
  buses: number | null;
}

export interface ScheduleState {
  routes: Map<string, RouteRecord>;
  stops: Map<string, number>;
  inFlight: Set<string>;
  watching: boolean;
  focus: string[];
  stopIds: string[];
  position: PositionIntervals | null;
  arrivalsMs: number | null;
  blocked: boolean;
  sweptAt: number | null;
  focusedAt: number | null;
  arrivedAt: number | null;
}

export interface Job {
  kind: 'positions' | 'arrivals';
  id: string;
  sweep: boolean;
}

const AT_ONCE = 3;
const FAST_ROUTES = 5;
const FAST_STOPS = 20;
const PROBE_MS = 15 * 60_000;
const EMPTY_ROUTE_MS = 15 * 60_000;
const EMPTY_FOCUS_MS = 60_000;
const NEVER = Number.NEGATIVE_INFINITY;

export function nextJob(state: ScheduleState, now: number): Job | null {
  if (!state.watching || state.inFlight.size >= AT_ONCE) return null;
  const position = state.blocked ? null : state.position;
  if (!position) return positionProbe(state, now) ?? (state.blocked ? null : arrivals(state, now));
  return (
    focused(state, position.focusMs, now) ?? arrivals(state, now) ?? sweep(state, position, now)
  );
}

export function started(state: ScheduleState, job: Job, now: number): void {
  state.inFlight.add(job.id);
  if (job.sweep) state.sweptAt = now;
  if (job.kind === 'positions' && !job.sweep) state.focusedAt = now;
  if (job.kind === 'arrivals') {
    state.arrivedAt = now;
    state.stops.set(job.id, now);
    return;
  }
  const route = state.routes.get(job.id);
  if (route) route.attemptedAt = now;
}

function focused(state: ScheduleState, focusMs: number, now: number): Job | null {
  if (now - (state.focusedAt ?? NEVER) < focusMs / FAST_ROUTES) return null;
  const shared = focusMs * Math.max(1, state.focus.length / FAST_ROUTES);
  const due = state.focus.filter((id) => {
    const route = state.routes.get(id);
    if (!route || state.inFlight.has(id)) return false;
    const interval = route.buses === 0 ? Math.max(shared, EMPTY_FOCUS_MS) : shared;
    return now - (route.attemptedAt ?? NEVER) >= interval;
  });
  const id = oldest(due, (candidate) => state.routes.get(candidate)?.attemptedAt);
  return id === null ? null : { kind: 'positions', id, sweep: false };
}

function arrivals(state: ScheduleState, now: number): Job | null {
  const interval =
    state.arrivalsMs === null
      ? PROBE_MS
      : state.arrivalsMs * Math.max(1, state.stopIds.length / FAST_STOPS);
  const gap = state.arrivalsMs === null ? PROBE_MS : state.arrivalsMs / FAST_STOPS;
  if (now - (state.arrivedAt ?? NEVER) < gap) return null;
  const due = state.stopIds.filter(
    (id) => !state.inFlight.has(id) && now - (state.stops.get(id) ?? NEVER) >= interval,
  );
  const id = oldest(due, (candidate) => state.stops.get(candidate));
  return id === null ? null : { kind: 'arrivals', id, sweep: false };
}

function sweep(state: ScheduleState, { sweepMs }: PositionIntervals, now: number): Job | null {
  let wanted = 0;
  let stalest: string | null = null;
  let stalestAt = Number.POSITIVE_INFINITY;
  let urgent: string | null = null;
  let urgentBuses = -1;

  for (const [id, route] of state.routes) {
    const attemptedAt = route.attemptedAt ?? NEVER;
    const empty = route.buses === 0;
    if (empty && now - attemptedAt < EMPTY_ROUTE_MS) continue;
    wanted++;
    if (state.inFlight.has(id)) continue;
    const late = 2 * Math.max(sweepMs, empty ? EMPTY_ROUTE_MS : 0);
    if (now - attemptedAt > late && (route.buses ?? 0) > urgentBuses) {
      urgent = id;
      urgentBuses = route.buses ?? 0;
    }
    if (attemptedAt < stalestAt) {
      stalest = id;
      stalestAt = attemptedAt;
    }
  }

  if (urgent !== null) return { kind: 'positions', id: urgent, sweep: true };
  const gap = sweepMs / Math.max(1, wanted);
  if (stalest === null || now - (state.sweptAt ?? NEVER) < gap) return null;
  return { kind: 'positions', id: stalest, sweep: true };
}

function positionProbe(state: ScheduleState, now: number): Job | null {
  let latest = NEVER;
  for (const { attemptedAt } of state.routes.values()) {
    latest = Math.max(latest, attemptedAt ?? NEVER);
  }
  if (now - latest < PROBE_MS) return null;
  const candidates = state.focus.length > 0 ? state.focus : [...state.routes.keys()];
  const id = oldest(candidates, (candidate) => state.routes.get(candidate)?.attemptedAt);
  return id === null ? null : { kind: 'positions', id, sweep: false };
}

function oldest(ids: string[], at: (id: string) => number | null | undefined): string | null {
  let found: string | null = null;
  let foundAt = Number.POSITIVE_INFINITY;
  for (const id of ids) {
    const time = at(id) ?? NEVER;
    if (time >= foundAt) continue;
    found = id;
    foundAt = time;
  }
  return found;
}
