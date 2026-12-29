import type { LiveStatus, RoutePositions, StopArrivals } from '@bus/shared';

export type LiveChange =
  | { type: 'positions'; data: RoutePositions }
  | { type: 'arrivals'; data: StopArrivals }
  | { type: 'status'; data: LiveStatus };

export class LiveState {
  private readonly routes = new Map<string, RoutePositions>();
  private readonly stops = new Map<string, StopArrivals>();
  private readonly listeners = new Set<(change: LiveChange) => void>();
  private current: LiveStatus = { state: 'live', sweepMs: null, focusMs: null };

  positions(): RoutePositions[] {
    return [...this.routes.values()];
  }

  route(routeId: string): RoutePositions | null {
    return this.routes.get(routeId) ?? null;
  }

  arrivals(stopId: string): StopArrivals | null {
    return this.stops.get(stopId) ?? null;
  }

  status(): LiveStatus {
    return this.current;
  }

  on(listener: (change: LiveChange) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  setPositions(data: RoutePositions): void {
    this.routes.set(data.routeId, data);
    this.emit({ type: 'positions', data });
  }

  setArrivals(data: StopArrivals): void {
    this.stops.set(data.stopId, data);
    this.emit({ type: 'arrivals', data });
  }

  setStatus(data: LiveStatus): void {
    const { state, sweepMs, focusMs } = this.current;
    if (data.state === state && data.sweepMs === sweepMs && data.focusMs === focusMs) return;
    this.current = data;
    this.emit({ type: 'status', data });
  }

  removeRoutesExcept(known: (routeId: string) => boolean): void {
    for (const routeId of this.routes.keys()) if (!known(routeId)) this.routes.delete(routeId);
  }

  private emit(change: LiveChange): void {
    for (const listener of this.listeners) listener(change);
  }
}
