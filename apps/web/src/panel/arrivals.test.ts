import type { Arrival } from '@bus/shared';
import { expect, it } from 'vitest';
import { indexCatalog } from '../api/catalog.js';
import { catalog } from '../testing.js';
import { arrivalRows, arrivalText } from './arrivals.js';

const NOW = 1_800_000_000_000;
const arrival = (seconds: number, stopsLeft: number, more: Partial<Arrival> = {}): Arrival => ({
  routeId: 'r1',
  plate: 'p',
  seconds,
  stopsLeft,
  lowFloor: false,
  ...more,
});

it.each([
  [223, 3, 0, '3분 · 3정거장 전'],
  [223, 3, 60, '2분 · 3정거장 전'],
  [223, 3, 170, '곧 도착'],
  [5, 0, 0, '곧 도착'],
  [59, 1, 0, '곧 도착'],
  [60, 1, 0, '1분 · 1정거장 전'],
  [223, 3, 600, '곧 도착'],
])('%i s and %i stops, %i s later: %s', (seconds, stops, later, text) => {
  expect(arrivalText(arrival(seconds, stops), NOW, NOW + later * 1000)).toBe(text);
});

it('sorts by time and says where the bus is heading', () => {
  const index = indexCatalog(catalog());
  const rows = arrivalRows(
    {
      stopId: 's1',
      fetchedAt: NOW,
      arrivals: [
        arrival(300, 5),
        arrival(60, 1, { routeId: 'r2', lowFloor: true }),
        arrival(9, 1, { routeId: 'gone' }),
      ],
    },
    index,
    NOW,
  );
  expect(rows.map((row) => row.key)).toHaveLength(2);
  expect(rows.map((row) => [row.route.name, row.heading, row.text, row.lowFloor])).toEqual([
    ['101', '대방', '1분 · 1정거장 전', true],
    ['100', '대방', '5분 · 5정거장 전', false],
  ]);
});

it('says when each bus arrives', () => {
  const index = indexCatalog(catalog());
  const fetchedAt = Date.parse('2026-12-30T15:36:10+09:00');
  const board = { stopId: 's1', fetchedAt, arrivals: [arrival(30, 1), arrival(360, 4)] };
  expect(arrivalRows(board, index, fetchedAt).map((row) => row.clock)).toEqual([
    null,
    '오후 3:42 도착',
  ]);
});

it('drops a bus that should have come over two minutes ago', () => {
  const index = indexCatalog(catalog());
  const board = { stopId: 's1', fetchedAt: NOW, arrivals: [arrival(60, 1), arrival(600, 6)] };
  expect(arrivalRows(board, index, NOW + 170_000)).toHaveLength(2);
  expect(arrivalRows(board, index, NOW + 190_000)).toHaveLength(1);
});

it('leaves out a bus that has already passed', () => {
  const index = indexCatalog(catalog());
  const board = { stopId: 's1', fetchedAt: NOW, arrivals: [arrival(0, 0), arrival(600, 6)] };
  expect(arrivalRows(board, index, NOW).map((row) => row.text)).toEqual(['10분 · 6정거장 전']);
});
