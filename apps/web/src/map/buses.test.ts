import { distance } from '@bus/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyView, type LiveView } from '../api/live.js';
import { indexCatalog } from '../api/catalog.js';
import { catalog, east, LIVE, positions } from '../testing.js';
import { BusMotion } from './buses.js';

const NOW = 1_800_000_000_000;
const none = { routeId: null, stopId: null };
const index = indexCatalog(catalog());

describe('BusMotion', () => {
  let motion: BusMotion;
  let view: LiveView;

  beforeEach(() => {
    motion = new BusMotion();
    view = { ...emptyView(), status: LIVE, connected: true };
  });

  const put = (routeId: string, metres: number, fetchedAt: number) => {
    view = {
      ...view,
      positions: new Map(view.positions).set(routeId, positions(routeId, metres, fetchedAt)),
    };
  };
  const at = (now: number, selection: { routeId: string | null; stopId: null } = none) =>
    motion.features(view, index, selection, now);
  const metresFrom = (metres: number, now: number) => {
    const [lng = 0, lat = 0] = at(now)[0]?.geometry.coordinates ?? [];
    return distance({ lat, lng }, east(metres));
  };

  it('describes each bus', () => {
    put('r1', 1000, NOW);
    expect(at(NOW)[0]).toMatchObject({
      type: 'Feature',
      geometry: { type: 'Point' },
      properties: {
        plate: '경남r1',
        routeId: 'r1',
        routeName: '100',
        routeType: '일반버스',
        kind: 'real',
        faded: false,
      },
    });
    expect(at(NOW)[0]?.properties.bearing).toBeCloseTo(90, 0);
    expect(at(NOW + 20_000)[0]?.properties.kind).toBe('estimated');
  });

  it.each(['exhausted', 'unavailable'] as const)(
    'leaves buses where they were seen when %s',
    (state) => {
      put('r1', 1000, NOW);
      view = { ...view, status: { state, sweepMs: null, focusMs: null, arrivals: true } };
      expect(metresFrom(1000, NOW + 300_000)).toBeLessThan(1);
      expect(at(NOW + 300_000)[0]?.properties.kind).toBe('estimated');
    },
  );

  it('finds where a vehicle is drawn by its plate', () => {
    put('r1', 1000, NOW);
    at(NOW);
    const found = motion.find('r1', '경남r1');
    expect(found && distance(found, east(1000))).toBeLessThan(1);
    expect(motion.find('r1', 'other')).toBeNull();
  });

  it('fades the buses of other routes when one is chosen', () => {
    put('r1', 1000, NOW);
    put('r2', 2000, NOW);
    const faded = at(NOW, { routeId: 'r2', stopId: null }).map((bus) => bus.properties.faded);
    expect(faded).toEqual([true, false]);
    const chosen = at(NOW, { routeId: 'r2', stopId: null }).map((bus) => bus.properties.chosen);
    expect(chosen).toEqual([false, true]);
  });

  it('glides to a new position near by', () => {
    put('r1', 1000, NOW);
    expect(metresFrom(1000, NOW)).toBeLessThan(1);
    put('r1', 1200, NOW + 2_000);
    expect(metresFrom(1000, NOW + 2_000)).toBeLessThan(1);
    expect(metresFrom(1100, NOW + 3_000)).toBeLessThan(1);
    expect(metresFrom(1200, NOW + 4_000)).toBeLessThan(1);
  });

  it('moves without stopping when positions come every 5 seconds', () => {
    for (let ms = 0; ms <= 22_500; ms += 100) {
      const step = Math.floor(ms / 5_000);
      if (ms % 5_000 === 0) put('r1', 1000 + step * 50, NOW + ms);
      at(NOW + ms);
    }
    expect(metresFrom(1175, NOW + 22_500)).toBeLessThan(1);
  });

  it('jumps to a position over 500 m away', () => {
    put('r1', 1000, NOW);
    at(NOW);
    put('r1', 1600, NOW + 2_000);
    expect(metresFrom(1600, NOW + 2_000)).toBeLessThan(1);
  });

  it('does not jump when a real position turns into an estimate', () => {
    put('r1', 1000, NOW);
    at(NOW + 9_900);
    expect(metresFrom(1000, NOW + 10_100)).toBeLessThan(5);
    expect(metresFrom(1065, NOW + 13_000)).toBeLessThan(3);
  });

  it('puts a bus where it stopped after hours of sleep, or drops it', () => {
    put('r1', 100, NOW);
    at(NOW);
    expect(metresFrom(1900, NOW + 9 * 60_000)).toBeLessThan(1);
    expect(at(NOW + 5 * 3_600_000)).toEqual([]);
  });

  it('forgets buses that are gone', () => {
    put('r1', 1000, NOW);
    at(NOW);
    view = { ...view, positions: new Map() };
    expect(at(NOW + 1_000)).toEqual([]);
    put('r1', 1200, NOW + 2_000);
    expect(metresFrom(1200, NOW + 2_000)).toBeLessThan(1);
  });

  it('skips routes that are not in the catalog', () => {
    put('unknown', 1000, NOW);
    expect(at(NOW)).toEqual([]);
  });
});
