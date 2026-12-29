import { nextStopNames } from '../panel/search.js';
import { buildPath, type Catalog, type Route, type RoutePath, type Stop } from '@bus/shared';

export interface CatalogIndex {
  version: string;
  catalog: Catalog;
  routes: Map<string, Route>;
  stops: Map<string, Stop>;
  paths: Map<string, RoutePath>;
  nextStops: Map<string, string>;
}

export async function fetchCatalog(): Promise<Catalog> {
  const response = await fetch('/api/catalog');
  if (!response.ok) throw new Error(`catalog answered ${response.status}`);
  return (await response.json()) as Catalog;
}

export function indexCatalog(catalog: Catalog): CatalogIndex {
  const stops = new Map(catalog.stops.map((stop) => [stop.id, stop]));
  return {
    version: catalog.version,
    catalog,
    routes: new Map(catalog.routes.map((route) => [route.id, route])),
    stops,
    paths: new Map(catalog.routes.map((route) => [route.id, buildPath(route, stops)])),
    nextStops: nextStopNames(catalog),
  };
}
