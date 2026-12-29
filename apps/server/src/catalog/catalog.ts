import type { Catalog, Route, Stop } from '@bus/shared';
import { createHash } from 'node:crypto';

export function createCatalog(routes: Route[], stops: Stop[]): Catalog {
  const content = { routes: routes.toSorted(byId), stops: stops.toSorted(byId) };
  const version = createHash('sha256').update(JSON.stringify(content)).digest('hex');
  return { version, ...content };
}

function byId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
