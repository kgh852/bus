import type { Arrival, Route, StopArrivals } from '@bus/shared';
import type { CatalogIndex } from '../api/catalog.js';

const OVERDUE_SECONDS = 120;

export interface ArrivalRow {
  key: string;
  route: Route;
  plate: string | null;
  heading: string;
  text: string;
  lowFloor: boolean;
}

export function arrivalText(arrival: Arrival, fetchedAt: number, now: number): string {
  const left = secondsLeft(arrival, fetchedAt, now);
  if (arrival.stopsLeft === 0 || left < 60) return '곧 도착';
  return `${Math.floor(left / 60)}분 · ${arrival.stopsLeft}정거장 전`;
}

export function arrivalRows(
  { stopId, fetchedAt, arrivals }: StopArrivals,
  index: CatalogIndex,
  now: number,
): ArrivalRow[] {
  return arrivals
    .filter((arrival) => !hasPassed(arrival) && !isOverdue(arrival, fetchedAt, now))
    .toSorted((a, b) => a.seconds - b.seconds)
    .flatMap((arrival, i) => {
      const route = index.routes.get(arrival.routeId);
      if (!route) return [];
      return {
        key: `${arrival.routeId} ${arrival.plate ?? i}`,
        route,
        plate: arrival.plate,
        heading: headingAt(route, stopId),
        text: arrivalText(arrival, fetchedAt, now),
        lowFloor: arrival.lowFloor,
      };
    });
}

export function hasPassed(arrival: Arrival): boolean {
  return arrival.seconds === 0 && arrival.stopsLeft === 0;
}

export function isOverdue(arrival: Arrival, fetchedAt: number, now: number): boolean {
  return secondsLeft(arrival, fetchedAt, now) <= -OVERDUE_SECONDS;
}

export function secondsLeft(arrival: Arrival, fetchedAt: number, now: number): number {
  return arrival.seconds - Math.max(0, now - fetchedAt) / 1000;
}

export function headingAt(route: Route, stopId: string): string {
  const stop = route.stops.find((candidate) => candidate.stopId === stopId);
  return stop?.direction === 1 ? route.startName : route.endName;
}
