const SOON_SECONDS = 60;
const KOREAN_TIME = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  hour: 'numeric',
  minute: '2-digit',
});

export interface Eta {
  seconds: number;
  stopsLeft: number;
  estimated: boolean;
}

export function isSoon({ seconds, stopsLeft, estimated }: Eta): boolean {
  return !estimated && (stopsLeft === 0 || seconds < SOON_SECONDS);
}

export function arrivalClock(eta: Eta, now: number): string | null {
  if (isSoon(eta)) return null;
  const at = Math.round(now / 1000 + Math.max(SOON_SECONDS, eta.seconds)) * 1000;
  return `${KOREAN_TIME.format(at)}${eta.estimated ? '쯤' : ''} 도착`;
}
