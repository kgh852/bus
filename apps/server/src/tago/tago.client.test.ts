import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Metrics } from '../ops/metrics.js';
import { Limiter } from './limiter.js';
import { TagoClient, TagoError } from './tago.client.js';

const KEY = 'very-secret-key';
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8');
const body = (items: unknown) =>
  JSON.stringify({ response: { header: { resultCode: '00' }, body: { items } } });
const bus = {
  vehicleno: '경남71자5190',
  gpslati: '35.2',
  gpslong: '128.5',
  nodeord: '46',
};

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

describe('TagoClient', () => {
  let handler: Handler;
  let requests: URL[];
  let metrics: Metrics;
  let limiter: Limiter;
  let warnings: string[];
  let client: TagoClient;
  let close: () => void;
  let baseUrl: string;

  const createClient = (timeoutMs?: number) =>
    new TagoClient({ key: KEY, cityCode: '38010', baseUrl, timeoutMs }, limiter, metrics, {
      warn: (message) => warnings.push(message),
    });

  beforeEach(async () => {
    requests = [];
    warnings = [];
    const server = createServer((request, response) => {
      requests.push(new URL(request.url ?? '', 'http://tago'));
      handler(request, response);
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    close = () => {
      server.closeAllConnections();
      server.close();
    };
    metrics = new Metrics();
    limiter = new Limiter(0);
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    client = createClient();
  });

  afterEach(() => close());

  const answer =
    (text: string, status = 200, headers: Record<string, string> = {}): Handler =>
    (_, response) =>
      response.writeHead(status, headers).end(text);

  const failure = async (call: Promise<unknown>): Promise<TagoError> => {
    const error = await call.then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(TagoError);
    return error as TagoError;
  };

  it('reads routes', async () => {
    handler = answer(fixture('routes'));
    const routes = await client.routes();
    expect(routes).toHaveLength(5);
    expect(routes.find((route) => route.name === '100')).toEqual({
      id: 'CWB379001000',
      name: '100',
      type: '일반버스',
      startName: '월영1차아파트',
      endName: '대방동종점',
    });
    expect(requests[0]?.pathname).toBe('/BusRouteInfo/GetRouteNoList');
    expect(Object.fromEntries(requests[0]?.searchParams ?? [])).toEqual({
      serviceKey: KEY,
      _type: 'json',
      cityCode: '38010',
      pageNo: '1',
      numOfRows: '500',
    });
  });

  it('reads the stops of a route', async () => {
    handler = answer(fixture('route-stops'));
    const { stops, order } = await client.routeStops('CWB379001000');
    expect(order).toHaveLength(138);
    expect(order[0]).toEqual({ stopId: 'CWB379001441', order: 1, direction: 0 });
    expect(order.at(-1)).toMatchObject({ order: 436, direction: 1 });
    expect(stops[0]).toEqual({
      id: 'CWB379001441',
      name: '월영1차아파트',
      number: '314702',
      lat: 35.17430863,
      lng: 128.5591801,
    });
    expect(requests[0]?.pathname).toBe('/BusRouteInfo/GetRouteAcctoThrghSttnList');
    expect(requests[0]?.searchParams.get('routeId')).toBe('CWB379001000');
  });

  it('reads positions', async () => {
    handler = answer(fixture('positions'));
    const positions = await client.positions('CWB379001000');
    expect(positions).toHaveLength(18);
    expect(positions[0]).toEqual({
      plate: '경남71자5190',
      lat: 35.206844,
      lng: 128.576589,
      order: 46,
    });
    expect(requests[0]?.pathname).toBe('/BusLcInfo/GetRouteAcctoBusLcList');
  });

  it('reads arrivals', async () => {
    handler = answer(fixture('arrivals'));
    const arrivals = await client.arrivals('CWB379000952');
    expect(arrivals).toHaveLength(5);
    expect(arrivals[0]).toEqual({
      routeId: 'CWB379001000',
      plate: '경남71자5025',
      seconds: 702,
      stopsLeft: 9,
      lowFloor: true,
    });
    expect(requests[0]?.pathname).toBe('/ArvlInfo/GetSttnAcctoArvlPrearngeInfoList');
    expect(requests[0]?.searchParams.get('nodeId')).toBe('CWB379000952');
  });

  it.each([
    ['a list', { item: [bus, bus] }, 2],
    ['one object', { item: bus }, 1],
    ['an empty list', { item: [] }, 0],
    ['an empty string', '', 0],
  ])('accepts items as %s', async (_, items, count) => {
    handler = answer(body(items));
    expect(await client.positions('r')).toHaveLength(count);
  });

  it('accepts numbers sent as numbers', async () => {
    handler = answer(body({ item: { ...bus, gpslati: 35.2, gpslong: 128.5, nodeord: 46 } }));
    expect(await client.positions('r')).toEqual([
      { plate: '경남71자5190', lat: 35.2, lng: 128.5, order: 46 },
    ]);
  });

  it.each([
    ['no latitude', { gpslati: '' }],
    ['a point at sea', { gpslati: '0', gpslong: '0' }],
    ['no plate', { vehicleno: '' }],
    ['a word for a number', { nodeord: 'NaN' }],
  ])('drops and counts only the bus with %s', async (_, broken) => {
    handler = answer(body({ item: [{ ...bus, ...broken }, bus] }));
    expect(await client.positions('r')).toHaveLength(1);
    expect(await metrics.registry.metrics()).toContain(
      'bus_tago_dropped_records_total{operation="positions"} 1',
    );
  });

  it('keeps an arrival without a plate', async () => {
    const arrival = { routeid: 'r', arrtime: 60, arrprevstationcnt: 1, vehicletp: '일반차량' };
    handler = answer(body({ item: arrival }));
    expect(await client.arrivals('s')).toEqual([
      { routeId: 'r', plate: null, seconds: 60, stopsLeft: 1, lowFloor: false },
    ]);
  });

  it('tries a dropped connection once more', async () => {
    handler = (request, response) =>
      requests.length === 1 ? request.socket.destroy() : response.end(fixture('positions'));
    expect(await client.positions('r')).toHaveLength(18);
    handler = (request) => request.socket.destroy();
    expect((await failure(client.positions('r'))).kind).toBe('network');
    expect(requests).toHaveLength(4);
  });

  it('keeps the gap between calls when it tries again', async () => {
    limiter = new Limiter(500);
    client = createClient();
    const times: number[] = [];
    handler = (request, response) => {
      times.push(performance.now());
      if (times.length === 1) request.socket.destroy();
      else response.end(fixture('positions'));
    };
    await client.positions('r');
    expect(times).toHaveLength(2);
    expect((times[1] ?? 0) - (times[0] ?? 0)).toBeGreaterThan(250);
  });

  it('warns once when TAGO holds back a part of a list', async () => {
    const list = (totalCount: unknown) =>
      JSON.stringify({
        response: { header: { resultCode: '00' }, body: { items: { item: [bus] }, totalCount } },
      });
    handler = answer(list(1));
    await client.positions('r');
    handler = answer(list('nonsense'));
    expect(await client.positions('r')).toHaveLength(1);
    expect(warnings).toEqual([]);
    handler = answer(list('501'));
    expect(await client.positions('r')).toHaveLength(1);
    await client.positions('r');
    expect(warnings).toEqual(['tago positions sent 1 of 501 records']);
  });

  it('gives up on silence', async () => {
    client = createClient(100);
    handler = () => {};
    expect((await failure(client.positions('r'))).kind).toBe('timeout');
    expect(requests).toHaveLength(2);
  });

  it('pauses all calls at the limit per second and keeps the daily budget', async () => {
    handler = answer(fixture('empty'), 200, {
      'x-ratelimit-remaining': '9476',
      'x-ratelimit-limit': '10000',
    });
    await client.positions('r');
    const pause = vi.spyOn(limiter, 'pause').mockImplementation(() => {});
    handler = answer(fixture('throttled'), 429, {
      'x-ratelimit-remaining': '0',
      'x-ratelimit-limit': '10',
    });
    expect((await failure(client.positions('r'))).kind).toBe('throttled');
    expect(pause).toHaveBeenCalledTimes(1);
    expect(requests).toHaveLength(2);
    expect(client.budget('positions')).toEqual({ remaining: 9476, limit: 10_000 });
  });

  it('empties the budget at the limit per day', async () => {
    const pause = vi.spyOn(limiter, 'pause');
    handler = answer(fixture('throttled').replace('"23"', '"22"'), 429);
    expect((await failure(client.positions('r'))).kind).toBe('exhausted');
    expect(pause).not.toHaveBeenCalled();
    expect(client.budget('positions')?.remaining).toBe(0);
  });

  it.each([
    ['a rejected key', fixture('rejected-key'), 403, 'key'],
    ['an error inside a 200', fixture('missing-parameter'), 200, 'upstream'],
    ['a page instead of JSON', '<html>', 200, 'upstream'],
    ['a server error', 'oops', 500, 'upstream'],
    ['an unexplained 429', '', 429, 'throttled'],
  ])('names %s', async (_, text, status, kind) => {
    handler = answer(text, status);
    expect((await failure(client.positions('r'))).kind).toBe(kind);
  });

  it('reads the budget of each operation from the headers', async () => {
    expect(client.budget('positions')).toBeNull();
    handler = answer(fixture('empty'), 200, {
      'x-ratelimit-remaining': '9926',
      'x-ratelimit-limit': '10000',
    });
    await client.positions('r');
    expect(client.budget('positions')).toEqual({ remaining: 9926, limit: 10_000 });
    expect(client.budget('arrivals')).toBeNull();
    expect(await metrics.registry.metrics()).toContain(
      'bus_tago_remaining{operation="positions"} 9926',
    );
  });

  it('never shows the key', async () => {
    const shown: string[] = [];
    const show = (error: TagoError) =>
      shown.push(error.message, error.stack ?? '', String(error.cause));
    client = createClient(100);
    handler = () => {};
    show(await failure(client.positions('r')));
    client = createClient();
    handler = (request) => request.socket.destroy();
    show(await failure(client.positions('r')));
    handler = answer(`bad ${KEY}`, 500);
    show(await failure(client.positions('r')));
    shown.push(await metrics.registry.metrics());
    expect(shown.join('\n')).not.toMatch(/very-secret-key|serviceKey/);
  });
});
