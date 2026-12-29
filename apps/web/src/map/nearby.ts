import { type Catalog, distance, type LatLng, type Stop } from '@bus/shared';

export interface NearbyStop {
  stop: Stop;
  metres: number;
}

const RADIUS_METRES = 500;
const MOST = 10;

export function nearbyStops(catalog: Pick<Catalog, 'stops'>, at: LatLng): NearbyStop[] {
  return catalog.stops
    .map((stop) => ({ stop, metres: distance(at, stop) }))
    .filter(({ metres }) => metres <= RADIUS_METRES)
    .sort((a, b) => a.metres - b.metres)
    .slice(0, MOST);
}
