import { describe, expect, it } from 'vitest';
import { buildPath, distance, place, pointAt } from './path.js';
import { at, path, route, stops } from './testing.js';

describe('distance', () => {
  it('is right within half a percent across the city', () => {
    const metres = distance({ lat: 35.2, lng: 128.6 }, { lat: 35.3, lng: 128.7 });
    expect(Math.abs(metres - 14_340)).toBeLessThan(75);
  });
});

describe('buildPath', () => {
  it('measures along the stops', () => {
    expect(path.points.map((point) => Math.round(point.metres))).toEqual([
      0, 400, 800, 1200, 1210, 1610, 2010, 2410,
    ]);
    expect(Math.round(path.length)).toBe(2410);
  });

  it('skips stops it does not know', () => {
    const known = new Map([...stops].slice(1));
    expect(buildPath(route, known).points).toHaveLength(7);
  });
});

describe('place', () => {
  it('finds the metres between two stops', () => {
    expect(place(path, { ...at(600, 0), order: 5 })).toBeCloseTo(600, 0);
  });

  it('uses the order to tell the way back from the way there', () => {
    expect(place(path, { ...at(600, 0), order: 20 })).toBeCloseTo(1810, 0);
  });

  it('uses the coordinates when the order is a few stops off', () => {
    expect(place(path, { ...at(1000, 0), order: 1 })).toBeCloseTo(1000, 0);
  });

  it('trusts the order over a few metres of noise near the turn', () => {
    expect(place(path, { ...at(1000, 8), order: 7 })).toBeCloseTo(1000, 0);
    expect(place(path, { ...at(1000, 2), order: 15 })).toBeCloseTo(1410, 0);
  });

  it('uses the ends for an order outside the list', () => {
    expect(place(path, { ...at(100, 10), order: 30 })).toBeCloseTo(2310, 0);
    expect(place(path, { ...at(100, 0), order: 0 })).toBeCloseTo(100, 0);
  });

  it('gives up over 300 m away', () => {
    expect(place(path, { ...at(600, -290), order: 5 })).not.toBeNull();
    expect(place(path, { ...at(600, -400), order: 5 })).toBeNull();
  });

  it('gives up on a path without segments', () => {
    expect(place({ points: [], length: 0 }, { ...at(0, 0), order: 1 })).toBeNull();
  });
});

describe('pointAt', () => {
  it('stays on the path', () => {
    expect(distance(pointAt(path, 9_999), at(0, 10))).toBeLessThan(1);
    expect(distance(pointAt(path, -5), at(0, 0))).toBeLessThan(1);
  });
});
