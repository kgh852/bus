import { distance, estimate, type Fix, type Kind, type LatLng, staleAfter } from '@bus/shared';
import type { Feature, Point } from 'geojson';
import type { CatalogIndex } from '../api/catalog.js';
import type { LiveView, Selection } from '../api/live.js';

export interface BusProperties {
  plate: string;
  routeId: string;
  routeName: string;
  routeType: string;
  kind: Kind;
  bearing: number | null;
  faded: boolean;
  chosen: boolean;
}

export type BusFeature = Feature<Point, BusProperties>;

interface Glide {
  lat: number;
  lng: number;
  since: number;
  lasts: number;
}

interface Shown extends LatLng {
  fetchedAt: number;
  kind: Kind;
  glide: Glide | null;
}

const LONGEST_SWEEP_MS = 180_000;
const SHORTEST_GLIDE_MS = 2_000;
const LONGEST_GLIDE_MS = 5_000;
const FARTHEST_GLIDE_METRES = 500;

export class BusMotion {
  private shown = new Map<string, Shown>();

  features(view: LiveView, index: CatalogIndex, selection: Selection, now: number): BusFeature[] {
    const sweepMs = movingSweep(view);
    const oldest = view.status ? now - staleAfter(view.status) : 0;
    const next = new Map<string, Shown>();
    const features: BusFeature[] = [];

    for (const { routeId, fetchedAt, buses } of view.positions.values()) {
      const route = index.routes.get(routeId);
      const path = index.paths.get(routeId);
      if (!route || !path || fetchedAt < oldest) continue;
      for (const fix of buses) {
        const key = `${routeId} ${fix.plate}`;
        const { bearing, kind, ...target } = estimate(path, fix, now, sweepMs);
        const shown = move(this.shown.get(key), fix, kind, target, now);
        next.set(key, shown);
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [shown.lng, shown.lat] },
          properties: {
            plate: fix.plate,
            routeId,
            routeName: route.name,
            routeType: route.type,
            kind,
            bearing,
            faded: selection.routeId !== null && selection.routeId !== routeId,
            chosen: selection.routeId === routeId,
          },
        });
      }
    }
    this.shown = next;
    return features;
  }

  find(routeId: string, plate: string): LatLng | null {
    return this.shown.get(`${routeId} ${plate}`) ?? null;
  }
}

function movingSweep({ status }: LiveView): number {
  if (status && status.state !== 'live') return 0;
  return Math.min(status?.sweepMs ?? LONGEST_SWEEP_MS, LONGEST_SWEEP_MS);
}

function move(before: Shown | undefined, fix: Fix, kind: Kind, target: LatLng, now: number): Shown {
  const glide = before ? glideFrom(before, fix, kind, target, now) : null;
  const left = glide ? 1 - (now - glide.since) / glide.lasts : 0;
  const current = left > 0 ? glide : null;
  return {
    lat: target.lat + (current ? current.lat * left : 0),
    lng: target.lng + (current ? current.lng * left : 0),
    fetchedAt: fix.fetchedAt,
    kind,
    glide: current,
  };
}

function glideFrom(before: Shown, fix: Fix, kind: Kind, target: LatLng, now: number): Glide | null {
  if (before.fetchedAt === fix.fetchedAt && before.kind === kind) return before.glide;
  if (distance(before, target) > FARTHEST_GLIDE_METRES) return null;
  const gap = fix.fetchedAt - before.fetchedAt;
  return {
    lat: before.lat - target.lat,
    lng: before.lng - target.lng,
    since: now,
    lasts: Math.min(LONGEST_GLIDE_MS, Math.max(SHORTEST_GLIDE_MS, gap)),
  };
}
