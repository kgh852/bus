import { expect, it } from 'vitest';
import { arrivalClock } from './clock.js';

const at = (time: string) => Date.parse(`2026-12-30T${time}+09:00`);

it.each([
  ['15:36:10', { seconds: 360, stopsLeft: 4, estimated: false }, '오후 3:42 도착'],
  ['15:36:50', { seconds: 390, stopsLeft: 4, estimated: false }, '오후 3:43 도착'],
  ['11:50:00', { seconds: 900, stopsLeft: 9, estimated: true }, '오후 12:05쯤 도착'],
  ['23:50:00', { seconds: 900, stopsLeft: 9, estimated: false }, '오전 12:05 도착'],
  ['08:00:30', { seconds: -10, stopsLeft: 1, estimated: true }, '오전 8:01쯤 도착'],
])('at %s in Korea, %o arrives at %s', (now, bus, text) => {
  expect(arrivalClock(bus, at(now))).toBe(text);
});

it('gives no time for a bus that is about to arrive', () => {
  const bus = { seconds: 59, stopsLeft: 1, estimated: false };
  expect(arrivalClock(bus, at('15:36:10'))).toBeNull();
  expect(arrivalClock({ ...bus, seconds: 90, stopsLeft: 0 }, at('15:36:10'))).toBeNull();
});

it('keeps the same time while the bus counts down', () => {
  const start = at('15:36:00');
  const texts = Array.from({ length: 2_000 }, (_, i) => {
    const passed = i * 137;
    return arrivalClock(
      { seconds: 360 - passed / 1000, stopsLeft: 4, estimated: false },
      start + passed,
    );
  });
  expect(new Set(texts.filter((text) => text !== null))).toEqual(new Set(['오후 3:42 도착']));
});
