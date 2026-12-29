import type { LiveView } from '../api/live.js';

export interface StatusText {
  summary: string;
  note: string;
}

export function statusText(view: LiveView, buses: number, now: number): StatusText {
  return { summary: summary(view, buses, now), note: note(view) };
}

function summary(view: LiveView, buses: number, now: number): string {
  if (view.positions.size === 0) return '버스 위치를 불러오는 중';
  if (buses === 0) return '지금 운행 중인 버스가 없어요';
  const shown = [...view.positions.values()].filter((route) => route.buses.length > 0);
  const oldest = shown.reduce((age, route) => Math.max(age, now - route.fetchedAt), 0);
  return `버스 ${buses.toLocaleString('ko-KR')}대 · 실제 위치 최대 ${ago(oldest)}`;
}

function note(view: LiveView): string {
  if (!view.connected) return '다시 연결하는 중이에요';
  if (view.status?.state === 'exhausted') {
    return '오늘 조회 한도를 다 써서 마지막 위치를 보여주고 있어요';
  }
  if (view.status?.state === 'unavailable') return '실시간 정보를 불러올 수 없어요';
  return '흐린 버스는 추정 위치예요';
}

export function ago(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return seconds < 60 ? `${seconds}초 전` : `${Math.floor(seconds / 60)}분 전`;
}
