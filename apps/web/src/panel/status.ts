import type { RoutePositions, StopArrivals } from '@bus/shared';
import type { LiveView } from '../api/live.js';

export interface StatusText {
  summary: string;
  note: string;
}

const OLD_POSITIONS_MS = 10 * 60_000;
const OLD_ARRIVALS_MS = 2 * 60_000;
const LOADING = '버스 위치를 불러오는 중';
const NONE_RUNNING = '지금 운행 중인 버스가 없어요';
const NONE_RECENT = '최근 버스 위치가 없어요';

export function statusText(
  view: LiveView,
  buses: number | null,
  routes: number,
  now: number,
): StatusText {
  return { summary: summary(view, buses, routes, now), note: note(view, buses) };
}

export function routeText(route: RoutePositions | undefined, now: number): string {
  if (!route) return LOADING;
  const age = Math.max(0, now - route.fetchedAt);
  if (route.buses.length > 0) return `운행 중 ${route.buses.length}대 · ${ago(age)} 위치`;
  return age > OLD_POSITIONS_MS ? NONE_RECENT : NONE_RUNNING;
}

export function arrivalsNote(
  arrivals: StopArrivals | null,
  available: boolean,
  now: number,
): string {
  if (!arrivals && available) return '도착 정보를 불러오는 중';
  if (!arrivals || now - arrivals.fetchedAt > OLD_ARRIVALS_MS) {
    return '도착 정보를 불러올 수 없어요';
  }
  return '도착 예정인 버스가 없어요';
}

function summary(view: LiveView, buses: number | null, routes: number, now: number): string {
  if (view.positions.size === 0 || buses === null) return LOADING;
  const answers = [...view.positions.values()];
  const shown = answers.filter((route) => route.buses.length > 0);
  if (buses > 0) {
    const oldest = shown.reduce((age, route) => Math.max(age, now - route.fetchedAt), 0);
    return `버스 ${buses.toLocaleString('ko-KR')}대 · 실제 위치 최대 ${ago(oldest)}`;
  }
  const newest = Math.max(...answers.map((route) => route.fetchedAt));
  if (shown.length > 0 || now - newest > OLD_POSITIONS_MS) return NONE_RECENT;
  return answers.length < routes / 2 ? LOADING : NONE_RUNNING;
}

function note(view: LiveView, buses: number | null): string {
  if (!view.connected) return '다시 연결하는 중이에요';
  if (view.status?.state === 'exhausted') {
    return buses
      ? '오늘 조회 한도를 다 써서 마지막 위치를 보여주고 있어요'
      : '오늘 조회 한도를 다 썼어요';
  }
  if (view.status?.state === 'unavailable') return '실시간 정보를 불러올 수 없어요';
  return '흐린 버스는 추정 위치예요';
}

function ago(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return seconds < 60 ? `${seconds}초 전` : `${Math.floor(seconds / 60)}분 전`;
}
