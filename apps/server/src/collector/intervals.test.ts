import { expect, it } from 'vitest';
import { arrivalInterval, positionIntervals } from './intervals.js';

const budget = (remaining: number, limit = 10_000) => ({ remaining, limit });

it.each([
  [10_000, 180, 5],
  [5_001, 180, 5],
  [5_000, 300, 10],
  [2_501, 300, 10],
  [2_500, 600, 30],
  [1_001, 600, 30],
  [1_000, 1_200, 60],
  [200, 1_200, 60],
])('%i calls left: city every %i s, chosen route every %i s', (remaining, sweep, focus) => {
  expect(positionIntervals(budget(remaining), 180_000, 5_000)).toEqual({
    sweepMs: sweep * 1000,
    focusMs: focus * 1000,
  });
});

it('stops below two percent', () => {
  expect(positionIntervals(budget(199), 180_000, 5_000)).toBeNull();
});

it('counts an unknown budget as full', () => {
  expect(positionIntervals(null, 180_000, 5_000)).toEqual({ sweepMs: 180_000, focusMs: 5_000 });
});

it('follows a higher limit', () => {
  const intervals = positionIntervals(budget(100_001, 200_000), 60_000, 5_000);
  expect(intervals).toEqual({ sweepMs: 60_000, focusMs: 5_000 });
});

it.each([
  [null, 30_000],
  [budget(2_500), 30_000],
  [budget(2_499), 60_000],
  [budget(200), 60_000],
  [budget(199), null],
])('arrivals with %o', (left, expected) => {
  expect(arrivalInterval(left)).toBe(expected);
});
