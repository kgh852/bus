import { describe, expect, it } from 'vitest';
import { emptyView } from '../api/live.js';
import { LIVE, positions } from '../testing.js';
import { arrivalsNote, routeText, statusText } from './status.js';

const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const ROUTES = 2;
const empty = (id: string, fetchedAt: number) => ({ ...positions(id, 0, fetchedAt), buses: [] });
const view = {
  ...emptyView(),
  connected: true,
  status: LIVE,
  positions: new Map([
    ['r1', positions('r1', 0, NOW - 125_000)],
    ['r2', positions('r2', 0, NOW - 4_000)],
  ]),
};

describe('statusText', () => {
  it('says how many buses there are and how old the oldest position is', () => {
    expect(statusText(view, 2, ROUTES, NOW)).toEqual({
      summary: '버스 2대 · 실제 위치 최대 2분 전',
      note: '흐린 버스는 추정 위치예요',
    });
    const fresh = { ...view, positions: new Map([['r2', positions('r2', 0, NOW - 4_000)]]) };
    expect(statusText(fresh, 1, ROUTES, NOW).summary).toBe('버스 1대 · 실제 위치 최대 4초 전');
  });

  it('is still loading before the first answer and before the first drawing', () => {
    const nothing = { ...view, positions: new Map() };
    expect(statusText(nothing, 0, ROUTES, NOW).summary).toBe('버스 위치를 불러오는 중');
    expect(statusText(view, null, ROUTES, NOW).summary).toBe('버스 위치를 불러오는 중');
    const first = { ...view, positions: new Map([['r1', empty('r1', NOW)]]) };
    expect(statusText(first, 0, 10, NOW).summary).toBe('버스 위치를 불러오는 중');
  });

  it('says that no bus runs only when fresh answers say so', () => {
    const none = (fetchedAt: number) => ({
      ...view,
      positions: new Map([
        ['r1', empty('r1', fetchedAt)],
        ['r2', empty('r2', fetchedAt)],
      ]),
    });
    expect(statusText(none(NOW), 0, ROUTES, NOW).summary).toBe('지금 운행 중인 버스가 없어요');
    expect(statusText(none(NOW - 20 * MINUTE), 0, ROUTES, NOW).summary).toBe(
      '최근 버스 위치가 없어요',
    );
    expect(statusText(view, 0, ROUTES, NOW).summary).toBe('최근 버스 위치가 없어요');
  });

  it.each([
    [
      { status: { ...LIVE, state: 'exhausted' as const } },
      2,
      '오늘 조회 한도를 다 써서 마지막 위치를 보여주고 있어요',
    ],
    [{ status: { ...LIVE, state: 'exhausted' as const } }, 0, '오늘 조회 한도를 다 썼어요'],
    [{ status: { ...LIVE, state: 'unavailable' as const } }, 2, '실시간 정보를 불러올 수 없어요'],
    [{ connected: false }, 2, '다시 연결하는 중이에요'],
  ])('explains %o with %i buses', (more, buses, note) => {
    expect(statusText({ ...view, ...more }, buses, ROUTES, NOW).note).toBe(note);
  });
});

describe('routeText', () => {
  it.each([
    [undefined, '버스 위치를 불러오는 중'],
    [positions('r1', 0, NOW - 4_000), '운행 중 1대 · 4초 전 위치'],
    [empty('r1', NOW - MINUTE), '지금 운행 중인 버스가 없어요'],
    [empty('r1', NOW - 20 * MINUTE), '최근 버스 위치가 없어요'],
  ])('%#', (route, text) => expect(routeText(route, NOW)).toBe(text));
});

describe('arrivalsNote', () => {
  const at = (fetchedAt: number) => ({ stopId: 's1', fetchedAt, arrivals: [] });
  it.each([
    [null, true, '도착 정보를 불러오는 중'],
    [null, false, '도착 정보를 불러올 수 없어요'],
    [at(NOW), true, '도착 예정인 버스가 없어요'],
    [at(NOW), false, '도착 예정인 버스가 없어요'],
    [at(NOW - 3 * MINUTE), true, '도착 정보를 불러올 수 없어요'],
  ])('%#', (arrivals, available, text) =>
    expect(arrivalsNote(arrivals, available, NOW)).toBe(text),
  );
});
