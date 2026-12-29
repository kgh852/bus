import { buildPath } from './path.js';
import type { Route, Stop } from './types.js';

const ORIGIN = { lat: 35.2, lng: 128.6 };
const METRES_PER_DEGREE = 111_195;

export function at(east: number, north: number): { lat: number; lng: number } {
  return {
    lat: ORIGIN.lat + north / METRES_PER_DEGREE,
    lng: ORIGIN.lng + east / (METRES_PER_DEGREE * Math.cos((ORIGIN.lat * Math.PI) / 180)),
  };
}

const corners: [order: number, east: number, north: number][] = [
  [1, 0, 0],
  [3, 400, 0],
  [7, 800, 0],
  [12, 1200, 0],
  [15, 1200, 10],
  [19, 800, 10],
  [22, 400, 10],
  [24, 0, 10],
];

export const stops = new Map<string, Stop>(
  corners.map(([order, east, north]) => {
    const id = `s${order}`;
    return [id, { id, name: id, number: null, ...at(east, north) }];
  }),
);

export const route: Route = {
  id: 'r',
  name: '100',
  type: '',
  startName: '',
  endName: '',
  stops: corners.map(([order]) => ({
    stopId: `s${order}`,
    order,
    direction: order < 15 ? 0 : 1,
  })),
};

export const path = buildPath(route, stops);
