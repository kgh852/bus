import { createServer } from 'node:http';

const KEY = 'e2e-secret-key';
const STOPS = 8;
const DAILY_LIMIT = 10_000;
const LAP_MS = 120_000;

const ROUTES = [
  { id: 'R100', name: '100', lat: 35.22, buses: [0, 0.5] },
  { id: 'R200', name: '200', lat: 35.24, buses: [0.25] },
  { id: 'R300', name: '300', lat: 35.26, buses: [] },
];

export interface Call {
  operation: string;
  id: string | null;
  at: number;
}

const calls: Call[] = [];
let exhausted = false;

const lng = (n: number) => 128.6 + n * 0.01;

function items(operation: string, id: string | null): object[] {
  const route = ROUTES.find((candidate) => candidate.id === id);
  if (operation === 'GetRouteNoList') {
    return ROUTES.map(({ id: routeid, name: routeno }) => ({
      routeid,
      routeno,
      routetp: '일반버스',
      startnodenm: '서쪽 종점',
      endnodenm: '동쪽 종점',
    }));
  }
  if (operation === 'GetRouteAcctoThrghSttnList' && route) {
    return Array.from({ length: STOPS }, (_, n) => ({
      nodeid: `S${route.name}${n}`,
      nodenm: `${route.name}번길 ${n + 1}`,
      nodeno: `${route.name}${100 + n}`,
      nodeord: n + 1,
      updowncd: 0,
      gpslati: route.lat,
      gpslong: lng(n),
    }));
  }
  if (operation === 'GetRouteAcctoBusLcList' && route) {
    return route.buses.map((ahead, i) => {
      const along = ((Date.now() / LAP_MS + ahead) % 1) * (STOPS - 1);
      return {
        vehicleno: `경남71자${route.name}${i}`,
        nodeord: Math.floor(along) + 1,
        gpslati: route.lat,
        gpslong: lng(along),
      };
    });
  }
  if (operation === 'GetSttnAcctoArvlPrearngeInfoList') {
    return [
      { nodeid: id, routeid: 'R100', arrtime: 400, arrprevstationcnt: 4, vehicletp: '저상버스' },
      { nodeid: id, routeid: 'R200', arrtime: 0, arrprevstationcnt: 0, vehicletp: '일반차량' },
      { nodeid: id, routeid: 'R200', arrtime: 30, arrprevstationcnt: 1, vehicletp: '일반차량' },
    ];
  }
  return [];
}

createServer((request, response) => {
  const url = new URL(request.url ?? '/', 'http://fake');
  const send = (status: number, body: unknown) => {
    response.writeHead(status, {
      'content-type': 'application/json',
      'x-ratelimit-limit': String(DAILY_LIMIT),
      'x-ratelimit-remaining': String(DAILY_LIMIT - calls.length),
    });
    response.end(JSON.stringify(body));
  };
  if (url.pathname === '/calls') return send(200, calls);
  if (url.pathname === '/exhaust') {
    exhausted = true;
    return send(200, {});
  }
  if (url.searchParams.get('serviceKey') !== KEY) return send(401, {});
  const operation = url.pathname.split('/').at(-1) ?? '';
  const id = url.searchParams.get('routeId') ?? url.searchParams.get('nodeId');
  calls.push({ operation, id, at: Date.now() });
  if (exhausted) {
    const cmmMsgHeader = { returnReasonCode: '22' };
    return send(429, { OpenAPI_ServiceResponse: { cmmMsgHeader } });
  }
  send(200, {
    response: { header: { resultCode: '00' }, body: { items: { item: items(operation, id) } } },
  });
}).listen(18099);
