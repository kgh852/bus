import type { Catalog } from '@bus/shared';
import { expect, it } from 'vitest';
import { east } from '../testing.js';
import { nearbyStops } from './nearby.js';

const catalog = (metres: number[]): Catalog => ({
  version: 'v',
  routes: [],
  stops: metres.map((m) => ({ id: `s${m}`, name: `s${m}`, number: null, ...east(m) })),
});

it('gives stops within 500 m, nearest first', () => {
  const found = nearbyStops(catalog([490, 30, 510, 200]), east(0));
  expect(found.map(({ stop, metres }) => [stop.id, Math.round(metres)])).toEqual([
    ['s30', 30],
    ['s200', 200],
    ['s490', 490],
  ]);
});

it('gives at most 10', () => {
  expect(nearbyStops(catalog([...Array(30).keys()]), east(0))).toHaveLength(10);
});
