import { expect, it } from 'vitest';
import { emptyView } from '../api/live.js';
import { LIVE, positions } from '../testing.js';
import { statusText } from './status.js';

const NOW = 1_800_000_000_000;
const view = {
  ...emptyView(),
  connected: true,
  status: LIVE,
  positions: new Map([
    ['r1', positions('r1', 0, NOW - 125_000)],
    ['r2', positions('r2', 0, NOW - 4_000)],
  ]),
};

it('says how many buses there are and how old the oldest position is', () => {
  expect(statusText(view, 2, NOW)).toEqual({
    summary: '버스 2대 · 실제 위치 최대 2분 전',
    note: '흐린 버스는 추정 위치예요',
  });
  expect(
    statusText({ ...view, positions: new Map([['r2', positions('r2', 0, NOW - 4_000)]]) }, 1, NOW)
      .summary,
  ).toBe('버스 1대 · 실제 위치 최대 4초 전');
});

it('says when buses are still coming in or there are none', () => {
  expect(statusText({ ...view, positions: new Map() }, 0, NOW).summary).toBe(
    '버스 위치를 불러오는 중',
  );
  const empty = { ...positions('r1', 0, NOW), buses: [] };
  expect(statusText({ ...view, positions: new Map([['r1', empty]]) }, 0, NOW).summary).toBe(
    '지금 운행 중인 버스가 없어요',
  );
});

it.each([
  [
    { status: { ...LIVE, state: 'exhausted' as const } },
    '오늘 조회 한도를 다 써서 마지막 위치를 보여주고 있어요',
  ],
  [{ status: { ...LIVE, state: 'unavailable' as const } }, '실시간 정보를 불러올 수 없어요'],
  [{ connected: false }, '다시 연결하는 중이에요'],
])('explains %o', (more, note) => {
  expect(statusText({ ...view, ...more }, 2, NOW).note).toBe(note);
});
