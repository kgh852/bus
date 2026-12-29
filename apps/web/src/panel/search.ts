import type { Catalog, Route, Stop } from '@bus/shared';

export interface Found {
  routes: Route[];
  stops: Stop[];
}

const MOST = 20;
const korean = new Intl.Collator('ko', { numeric: true });

export function search(catalog: Pick<Catalog, 'routes' | 'stops'>, text: string): Found {
  const wanted = normal(text);
  if (!wanted) return { routes: [], stops: [] };
  return {
    routes: best(catalog.routes, (route) => rank(normal(route.name), wanted)),
    stops: best(catalog.stops, (stop) =>
      Math.min(
        rank(normal(stop.name), wanted),
        stop.number?.startsWith(wanted) ? PREFIX : NO_MATCH,
      ),
    ),
  };
}

export function nextStopNames(catalog: Pick<Catalog, 'routes' | 'stops'>): Map<string, string> {
  const names = new Map(catalog.stops.map((stop) => [stop.id, stop.name]));
  const next = new Map<string, string>();
  for (const { stops } of catalog.routes) {
    stops.forEach(({ stopId }, i) => {
      const name = names.get(stops[i + 1]?.stopId ?? '');
      if (name && !next.has(stopId)) next.set(stopId, name);
    });
  }
  return next;
}

const EXACT = 0;
const PREFIX = 1;
const PART = 2;
const NO_MATCH = 3;

function rank(name: string, wanted: string): number {
  if (name === wanted) return EXACT;
  if (name.startsWith(wanted)) return PREFIX;
  return name.includes(wanted) ? PART : NO_MATCH;
}

function best<T extends { name: string }>(entries: T[], rankOf: (entry: T) => number): T[] {
  return entries
    .map((entry) => ({ entry, rank: rankOf(entry) }))
    .filter((match) => match.rank < NO_MATCH)
    .sort((a, b) => a.rank - b.rank || korean.compare(a.entry.name, b.entry.name))
    .slice(0, MOST)
    .map((match) => match.entry);
}

function normal(text: string): string {
  return text.normalize('NFC').replace(/\s+/g, '').toLowerCase();
}
