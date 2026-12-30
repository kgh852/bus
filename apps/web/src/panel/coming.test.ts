import type { Arrival, StopArrivals } from '@bus/shared';
import { expect, it } from 'vitest';
import { indexCatalog } from '../api/catalog.js';
import { catalog, east, positions } from '../testing.js';
import { comingBuses, comingText, minutesApart, stopsAt } from './coming.js';

const NOW = 1_800_000_000_000;
const index = indexCatalog(catalog());
const route = index.routes.get('r1')!;
const fix = (plate: string, metres: number, fetchedAt = NOW) => ({
  plate,
  ...east(metres),
  order: Math.floor(metres / 1000) + 1,
  fetchedAt,
});
const live = (...buses: ReturnType<typeof fix>[]) => ({ ...positions('r1', 0, NOW), buses });
const arrival = (plate: string | null, seconds: number, stopsLeft: number): Arrival => ({
  routeId: 'r1',
  plate,
  seconds,
  stopsLeft,
  lowFloor: false,
});
const board = (...arrivals: Arrival[]): StopArrivals => ({
  stopId: 's5',
  fetchedAt: NOW,
  arrivals,
});
const coming = (
  from: ReturnType<typeof live> | undefined,
  arrivals: StopArrivals | null,
  now = NOW,
) => comingBuses(route, 's5', index, from, arrivals, now);

it('adds the buses behind the announced one, from their positions', () => {
  const buses = coming(live(fix('a', 4_300), fix('b', 800)), board(arrival('a', 90, 1)));
  expect(buses.map(({ plate, stopsLeft, estimated }) => [plate, stopsLeft, estimated])).toEqual([
    ['a', 1, false],
    ['b', 5, true],
  ]);
  expect(buses[0]?.seconds).toBe(90);
  expect(buses[1]?.seconds).toBeCloseTo(600, -1);
});

it('shows a bus announced without a plate once', () => {
  const both = live(fix('a', 4_300), fix('b', 800));
  const plates = (...arrivals: Arrival[]) =>
    coming(both, board(...arrivals)).map((bus) => bus.plate);
  expect(plates(arrival(null, 90, 1))).toEqual([null, 'b']);
  expect(plates(arrival(null, 90, 2))).toEqual([null, 'b']);
  expect(plates(arrival(null, 90, 1), arrival(null, 600, 5))).toEqual([null, null]);
  expect(plates(arrival('a', 90, 1), arrival(null, 600, 5))).toEqual(['a', null]);
});

it('keeps other buses when the one without a plate has no position or has passed', () => {
  const far = live(fix('b', 800));
  const plates = (one: Arrival) => coming(far, board(one)).map((bus) => bus.plate);
  expect(plates(arrival(null, 90, 1))).toEqual([null, 'b']);
  expect(plates(arrival(null, 0, 0))).toEqual(['b']);
});

it('counts both kinds down', () => {
  const buses = coming(live(fix('b', 800)), board(arrival('a', 90, 1)), NOW + 30_000);
  expect(buses[0]?.seconds).toBe(60);
  expect(buses[1]?.seconds).toBeCloseTo(570, -1);
});

it('leaves out buses that passed, wait at the terminal, or were seen long ago', () => {
  const passed = coming(live(fix('a', 4_800)), board(arrival('a', 0, 0)));
  expect(passed).toEqual([]);
  expect(coming(live(fix('b', 10)), board())).toEqual([]);
  expect(coming(live(fix('b', 800, NOW - 121_000)), board())).toEqual([]);
  expect(comingBuses(route, 's1', index, live(fix('b', 2_500)), null, NOW)).toEqual([]);
});

it('has nothing before the first answers, and ignores the board of another stop', () => {
  expect(coming(undefined, null)).toEqual([]);
  expect(coming(undefined, { ...board(arrival('a', 90, 1)), stopId: 's1' })).toEqual([]);
});

it.each([
  [{ seconds: 223, stopsLeft: 3, estimated: false }, '3분 · 3정거장 전'],
  [{ seconds: 30, stopsLeft: 1, estimated: false }, '곧 도착'],
  [{ seconds: 1_270, stopsLeft: 19, estimated: true }, '약 21분 · 19정거장 전'],
  [{ seconds: 20, stopsLeft: 1, estimated: true }, '약 1분 · 1정거장 전'],
])('%o reads %s', (bus, text) => {
  expect(comingText(bus)).toBe(text);
});

it('says how far apart the buses are', () => {
  const at = (seconds: number) => ({
    plate: null,
    seconds,
    stopsLeft: 1,
    estimated: true,
    lowFloor: false,
  });
  expect(minutesApart([])).toBeNull();
  expect(minutesApart([at(60)])).toBeNull();
  expect(minutesApart([at(60), at(1_080), at(2_100)])).toBe(17);
  expect(minutesApart([at(60), at(70)])).toBe(1);
});

it('knows which routes stop where', () => {
  expect(stopsAt(route, 's5')).toBe(true);
  expect(stopsAt(route, 'elsewhere')).toBe(false);
  expect(stopsAt(undefined, 's5')).toBe(false);
});
