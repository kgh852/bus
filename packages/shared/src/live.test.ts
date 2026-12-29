import { expect, it } from 'vitest';
import { staleAfter } from './live.js';

it.each([
  [{ state: 'live', sweepMs: 180_000, focusMs: 5_000 }, 10],
  [{ state: 'live', sweepMs: 1_200_000, focusMs: 60_000 }, 40],
  [{ state: 'live', sweepMs: null, focusMs: null }, 10],
  [{ state: 'exhausted', sweepMs: null, focusMs: null }, 60],
  [{ state: 'unavailable', sweepMs: 180_000, focusMs: 5_000 }, 60],
] as const)('%o keeps positions for %i minutes', (status, minutes) => {
  expect(staleAfter(status)).toBe(minutes * 60_000);
});
