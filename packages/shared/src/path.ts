import type { Route, Stop } from './types.js';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface PathPoint extends LatLng {
  order: number;
  metres: number;
}

export interface RoutePath {
  points: PathPoint[];
  length: number;
}

const METRES_PER_DEGREE = 111_195;
const SEGMENTS_AROUND = 3;
const FARTHEST_METRES = 300;
const METRES_PER_SEGMENT_OFF = 15;

export function distance(a: LatLng, b: LatLng): number {
  const { x, y } = offset(a, b);
  return Math.hypot(x, y);
}

export function buildPath(route: Route, stops: Map<string, Stop>): RoutePath {
  const points: PathPoint[] = [];
  for (const { stopId, order } of route.stops) {
    const stop = stops.get(stopId);
    if (!stop) continue;
    const last = points.at(-1);
    const metres = last ? last.metres + distance(last, stop) : 0;
    points.push({ lat: stop.lat, lng: stop.lng, order, metres });
  }
  return { points, length: points.at(-1)?.metres ?? 0 };
}

export function place(path: RoutePath, position: LatLng & { order: number }): number | null {
  const center = segmentOf(path, (point) => point.order <= position.order);
  let least = Number.POSITIVE_INFINITY;
  let metres: number | null = null;
  for (let i = center - SEGMENTS_AROUND; i <= center + SEGMENTS_AROUND; i++) {
    const start = path.points[i];
    const end = path.points[i + 1];
    if (!start || !end) continue;
    const projected = project(start, end, position);
    const cost = projected.away + METRES_PER_SEGMENT_OFF * Math.abs(i - center);
    if (projected.away > FARTHEST_METRES || cost > least) continue;
    least = cost;
    metres = projected.metres;
  }
  return metres;
}

export function pointAt(path: RoutePath, metres: number): LatLng & { bearing: number | null } {
  const index = segmentOf(path, (point) => point.metres <= metres);
  const start = path.points[index];
  const end = path.points[index + 1];
  if (!start || !end) throw new Error('path has no segments');
  const length = end.metres - start.metres;
  const share = length === 0 ? 0 : Math.min(1, Math.max(0, (metres - start.metres) / length));
  return {
    lat: start.lat + (end.lat - start.lat) * share,
    lng: start.lng + (end.lng - start.lng) * share,
    bearing: length === 0 ? null : bearing(start, end),
  };
}

function segmentOf(path: RoutePath, reached: (point: PathPoint) => boolean): number {
  const last = path.points.findLastIndex(reached);
  return Math.max(0, Math.min(last, path.points.length - 2));
}

function project(
  start: PathPoint,
  end: PathPoint,
  position: LatLng,
): { away: number; metres: number } {
  const segment = offset(start, end);
  const bus = offset(start, position);
  const squared = segment.x ** 2 + segment.y ** 2;
  const share =
    squared === 0 ? 0 : Math.min(1, Math.max(0, (bus.x * segment.x + bus.y * segment.y) / squared));
  return {
    away: Math.hypot(bus.x - segment.x * share, bus.y - segment.y * share),
    metres: start.metres + (end.metres - start.metres) * share,
  };
}

function bearing(from: LatLng, to: LatLng): number {
  const { x, y } = offset(from, to);
  return ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
}

function offset(from: LatLng, to: LatLng): { x: number; y: number } {
  const middle = (((from.lat + to.lat) / 2) * Math.PI) / 180;
  return {
    x: (to.lng - from.lng) * METRES_PER_DEGREE * Math.cos(middle),
    y: (to.lat - from.lat) * METRES_PER_DEGREE,
  };
}
