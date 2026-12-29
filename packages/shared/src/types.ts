export interface Stop {
  id: string;
  name: string;
  number: string | null;
  lat: number;
  lng: number;
}

export interface RouteStop {
  stopId: string;
  order: number;
  direction: 0 | 1;
}

export interface Route {
  id: string;
  name: string;
  type: string;
  startName: string;
  endName: string;
  stops: RouteStop[];
}

export interface Catalog {
  version: string;
  routes: Route[];
  stops: Stop[];
}

export interface BusPosition {
  plate: string;
  lat: number;
  lng: number;
  order: number;
}

export interface Arrival {
  routeId: string;
  plate: string | null;
  seconds: number;
  stopsLeft: number;
  lowFloor: boolean;
}

export interface StopArrivals {
  stopId: string;
  fetchedAt: number;
  arrivals: Arrival[];
}

export interface LiveStatus {
  state: 'live' | 'exhausted' | 'unavailable';
  sweepMs: number | null;
  focusMs: number | null;
  arrivals: boolean;
}
