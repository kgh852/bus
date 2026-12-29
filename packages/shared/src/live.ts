import type { Fix } from './estimate.js';
import type { LiveStatus, StopArrivals } from './types.js';

export interface RoutePositions {
  routeId: string;
  fetchedAt: number;
  buses: Fix[];
}

export interface Snapshot {
  catalogVersion: string;
  now: number;
  positions: RoutePositions[];
  arrivals: StopArrivals | null;
  status: LiveStatus;
}

const MINUTE = 60_000;

export function staleAfter(status: LiveStatus): number {
  if (status.state !== 'live') return 60 * MINUTE;
  return Math.max(10 * MINUTE, 2 * (status.sweepMs ?? 0));
}
