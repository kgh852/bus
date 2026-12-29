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
