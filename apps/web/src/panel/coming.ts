import { place, type Route, type RoutePositions, type StopArrivals } from '@bus/shared';
import type { CatalogIndex } from '../api/catalog.js';
import { hasPassed, isOverdue, secondsLeft } from './arrivals.js';
import { type Eta, isSoon } from './clock.js';

const METRES_PER_SECOND = 7;
const TERMINAL_METRES = 50;
const OLD_POSITIONS_MS = 120_000;
const SAME_BUS_STOPS = 3;

export interface ComingBus extends Eta {
  plate: string | null;
  lowFloor: boolean;
}

export function stopsAt(route: Route | undefined, stopId: string): boolean {
  return route?.stops.some((stop) => stop.stopId === stopId) ?? false;
}

export function comingBuses(
  route: Route,
  stopId: string,
  index: CatalogIndex,
  positions: RoutePositions | undefined,
  board: StopArrivals | null,
  now: number,
): ComingBus[] {
  const listed =
    board?.stopId === stopId
      ? board.arrivals.filter((arrival) => arrival.routeId === route.id)
      : [];
  const fetchedAt = board?.fetchedAt ?? now;
  const announced = listed
    .filter((arrival) => !hasPassed(arrival) && !isOverdue(arrival, fetchedAt, now))
    .map((arrival) => ({
      plate: arrival.plate,
      seconds: secondsLeft(arrival, fetchedAt, now),
      stopsLeft: arrival.stopsLeft,
      estimated: false,
      lowFloor: arrival.lowFloor,
    }));
  const known = new Set(listed.map((arrival) => arrival.plate));
  const behind = estimatedBuses(route, stopId, index, positions, now).filter(
    (bus) => !known.has(bus.plate),
  );
  for (const bus of announced) if (bus.plate === null) leaveOutSame(bus, behind);
  return [...announced, ...behind].sort((a, b) => a.seconds - b.seconds);
}

export function comingText(eta: Eta): string {
  if (isSoon(eta)) return '곧 도착';
  const { seconds, stopsLeft, estimated } = eta;
  const minutes = Math.max(1, Math.floor(seconds / 60));
  return `${estimated ? '약 ' : ''}${minutes}분 · ${stopsLeft}정거장 전`;
}

export function minutesApart(buses: ComingBus[]): number | null {
  const first = buses[0];
  const last = buses.at(-1);
  if (!first || !last || buses.length < 2) return null;
  return Math.max(1, Math.round((last.seconds - first.seconds) / (buses.length - 1) / 60));
}

function leaveOutSame(announced: ComingBus, estimated: ComingBus[]): void {
  const apart = (bus: ComingBus) => Math.abs(bus.stopsLeft - announced.stopsLeft);
  const [closest] = estimated.toSorted((a, b) => apart(a) - apart(b));
  if (closest && apart(closest) <= SAME_BUS_STOPS) {
    estimated.splice(estimated.indexOf(closest), 1);
  }
}

function estimatedBuses(
  route: Route,
  stopId: string,
  index: CatalogIndex,
  positions: RoutePositions | undefined,
  now: number,
): ComingBus[] {
  const path = index.paths.get(route.id);
  if (!path || !positions) return [];
  const orders = new Set(
    route.stops.filter((stop) => stop.stopId === stopId).map((stop) => stop.order),
  );
  return positions.buses.flatMap((fix) => {
    const age = Math.max(0, now - fix.fetchedAt);
    const metres = place(path, fix);
    if (metres === null || metres <= TERMINAL_METRES || age > OLD_POSITIONS_MS) return [];
    const ahead = path.points.filter((point) => point.metres > metres);
    const target = ahead.findIndex((point) => orders.has(point.order));
    const stop = ahead[target];
    if (!stop) return [];
    const seconds = (stop.metres - metres) / METRES_PER_SECOND - age / 1000;
    return { plate: fix.plate, seconds, stopsLeft: target + 1, estimated: true, lowFloor: false };
  });
}
