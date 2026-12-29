import { describe, expect, it } from 'vitest';
import { estimate, type Fix } from './estimate.js';
import { distance } from './path.js';
import { at, path } from './testing.js';

const SWEEP = 180_000;
const START = 1_000_000;

const fix = (east: number, order: number, more: Partial<Fix> = {}): Fix => ({
  plate: 'p',
  ...at(east, 0),
  order,
  fetchedAt: START,
  ...more,
});
const after = (seconds: number, from: Fix) => estimate(path, from, START + seconds * 1000, SWEEP);

describe('estimate', () => {
  it('is the real position for 10 seconds', () => {
    const bus = fix(450, 3, at(450, -80));
    const { lat, lng, kind } = after(10, bus);
    expect({ lat, lng, kind }).toEqual({ lat: bus.lat, lng: bus.lng, kind: 'real' });
    expect(after(11, bus).kind).toBe('estimated');
  });

  it('moves along the path at 18 km/h', () => {
    expect(distance(after(60, fix(450, 3)), at(750, 0))).toBeLessThan(1);
  });

  it('drifts onto the path instead of jumping', () => {
    const bus = fix(450, 3, at(450, -100));
    expect(distance(after(30, bus), at(600, -50))).toBeLessThan(1);
    expect(distance(after(60, bus), at(750, 0))).toBeLessThan(1);
  });

  it('turns with the path', () => {
    expect(after(60, fix(450, 3)).bearing).toBeCloseTo(90, 0);
    expect(after(60, fix(600, 20)).bearing).toBeCloseTo(270, 0);
  });

  it('stands still after two sweep intervals', () => {
    const bus = fix(100, 1);
    expect(after(5 * 3600, bus)).toEqual(after(360, bus));
    expect(distance(after(360, bus), at(510, 10))).toBeLessThan(1);
  });

  it('waits at the terminal', () => {
    for (const bus of [fix(30, 1), fix(30, 24, at(30, 10))]) {
      const { lat, lng } = after(120, bus);
      expect({ lat, lng }).toEqual({ lat: bus.lat, lng: bus.lng });
    }
  });

  it('never passes the end of the path', () => {
    expect(distance(after(360, fix(300, 22, at(300, 10))), at(0, 10))).toBeLessThan(1);
  });

  it('leaves a bus off its route where it was seen', () => {
    const bus = fix(600, 5, at(600, -400));
    expect(after(120, bus)).toEqual({
      lat: bus.lat,
      lng: bus.lng,
      bearing: null,
      kind: 'off-route',
    });
  });

  it('does not run backwards when the clock is behind', () => {
    expect(after(-30, fix(450, 3)).kind).toBe('real');
  });
});
