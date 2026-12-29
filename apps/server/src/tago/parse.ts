import type { Arrival, BusPosition, Route, RouteStop, Stop } from '@bus/shared';
import { z } from 'zod';

const text = z.union([z.string().trim().min(1), z.number().transform(String)]);
const number = z.union([
  z.number(),
  z
    .string()
    .regex(/^-?\d+(\.\d+)?$/)
    .transform(Number),
]);
const latitude = number.pipe(z.number().min(33).max(39));
const longitude = number.pipe(z.number().min(124).max(132));
const optionalText = text.nullish().catch(null);

export type RouteSummary = Omit<Route, 'stops'>;

export const routeRecord = z
  .object({
    routeid: text,
    routeno: text,
    routetp: optionalText,
    startnodenm: optionalText,
    endnodenm: optionalText,
  })
  .transform((raw): RouteSummary => ({
    id: raw.routeid,
    name: raw.routeno,
    type: raw.routetp ?? '',
    startName: raw.startnodenm ?? '',
    endName: raw.endnodenm ?? '',
  }));

export const routeStopRecord = z
  .object({
    nodeid: text,
    nodenm: text,
    nodeno: optionalText,
    nodeord: number,
    updowncd: optionalText,
    gpslati: latitude,
    gpslong: longitude,
  })
  .transform((raw): { stop: Stop; routeStop: RouteStop } => ({
    stop: {
      id: raw.nodeid,
      name: raw.nodenm,
      number: raw.nodeno ?? null,
      lat: raw.gpslati,
      lng: raw.gpslong,
    },
    routeStop: {
      stopId: raw.nodeid,
      order: raw.nodeord,
      direction: raw.updowncd === '1' ? 1 : 0,
    },
  }));

export const positionRecord = z
  .object({ vehicleno: text, gpslati: latitude, gpslong: longitude, nodeord: number })
  .transform((raw): BusPosition => ({
    plate: raw.vehicleno,
    lat: raw.gpslati,
    lng: raw.gpslong,
    order: raw.nodeord,
  }));

export const arrivalRecord = z
  .object({
    routeid: text,
    vehicleno: optionalText,
    arrtime: number,
    arrprevstationcnt: number,
    vehicletp: optionalText,
  })
  .transform((raw): Arrival => ({
    routeId: raw.routeid,
    plate: raw.vehicleno ?? null,
    seconds: raw.arrtime,
    stopsLeft: raw.arrprevstationcnt,
    lowFloor: raw.vehicletp === '저상버스',
  }));

const envelope = z.object({
  response: z.object({
    header: z.object({ resultCode: z.string() }),
    body: z.object({
      items: z.union([
        z.object({ item: z.union([z.array(z.unknown()), z.unknown()]) }),
        z.literal('').transform(() => ({ item: [] })),
      ]),
    }),
  }),
});

const SUCCESS = '00';

export function readItems(body: string): unknown[] | null {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const parsed = envelope.safeParse(json);
  if (!parsed.success || parsed.data.response.header.resultCode !== SUCCESS) return null;
  const { item } = parsed.data.response.body.items;
  return Array.isArray(item) ? item : [item];
}
