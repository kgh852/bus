import { type LatLng, place, pointAt, type RoutePath } from './path.js';
import type { BusPosition } from './types.js';

export interface Fix extends BusPosition {
  fetchedAt: number;
}

export type Kind = 'real' | 'estimated' | 'off-route';

export interface Estimate extends LatLng {
  bearing: number | null;
  kind: Kind;
}

const METRES_PER_SECOND = 5;
const REAL_FOR_MS = 10_000;
const TERMINAL_METRES = 50;
const DRIFT_METRES = 300;

export function estimate(path: RoutePath, fix: Fix, now: number, sweepMs: number): Estimate {
  const seen = { lat: fix.lat, lng: fix.lng };
  const age = Math.max(0, now - fix.fetchedAt);
  const from = place(path, fix);
  if (from === null) {
    return { ...seen, bearing: null, kind: age <= REAL_FOR_MS ? 'real' : 'off-route' };
  }
  const start = pointAt(path, from);
  if (age <= REAL_FOR_MS) return { ...seen, bearing: start.bearing, kind: 'real' };
  if (from <= TERMINAL_METRES || from >= path.length - TERMINAL_METRES) {
    return { ...seen, bearing: start.bearing, kind: 'estimated' };
  }
  const moving = Math.min(age, 2 * sweepMs) / 1000;
  const to = Math.min(path.length, from + moving * METRES_PER_SECOND);
  const end = pointAt(path, to);
  const drift = Math.max(0, 1 - (to - from) / DRIFT_METRES);
  return {
    lat: end.lat + (seen.lat - start.lat) * drift,
    lng: end.lng + (seen.lng - start.lng) * drift,
    bearing: end.bearing,
    kind: 'estimated',
  };
}
