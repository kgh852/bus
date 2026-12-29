import { expect, it } from 'vitest';
import { readSelection, selectionUrl } from './url.js';

it.each([
  ['', { routeId: null, stopId: null }],
  ['?route=r1', { routeId: 'r1', stopId: null }],
  ['?route=r1&stop=s1', { routeId: 'r1', stopId: 's1' }],
])('reads and writes %s', (query, selection) => {
  expect(readSelection(query)).toEqual(selection);
  expect(selectionUrl(selection)).toBe(query || '/');
});
