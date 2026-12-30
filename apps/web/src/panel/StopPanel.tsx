import type { Route, Stop } from '@bus/shared';
import type { CatalogIndex } from '../api/catalog.js';
import type { LiveView } from '../api/live.js';
import { type ArrivalRow, arrivalRows } from './arrivals.js';
import { Badge } from './Badge.js';
import { comingBuses, stopsAt } from './coming.js';
import { stopDetail } from './lists.js';
import { NextBuses } from './NextBuses.js';
import { arrivalsNote } from './status.js';
import { useNow } from './useNow.js';

const OLD_MS = 90_000;

interface Props {
  stop: Stop;
  route: Route | undefined;
  index: CatalogIndex;
  view: LiveView;
  onArrival: (arrival: Pick<ArrivalRow, 'route' | 'plate'>) => void;
  onRoute: (route: Route) => void;
  onClose: () => void;
}

export function StopPanel({ stop, route, index, view, onArrival, onRoute, onClose }: Props) {
  const now = useNow() + view.clockOffset;
  const { arrivals } = view;
  const all = arrivals ? arrivalRows(arrivals, index, now) : [];
  const chosen = route && stopsAt(route, stop.id) ? route : undefined;
  const rows = all.filter((row) => row.route.id !== chosen?.id);
  const coming = new Set(all.map((row) => row.route.id));
  const idle = index.catalog.routes.filter(
    (other) => other.id !== chosen?.id && !coming.has(other.id) && stopsAt(other, stop.id),
  );
  const age = arrivals ? now - arrivals.fetchedAt : 0;
  const note = arrivalsNote(arrivals, view.status?.arrivals ?? true, now);
  return (
    <>
      <header>
        <h1>
          {stop.name}
          <small>{stopDetail(stop, index)}</small>
        </h1>
        <button type="button" className="close" aria-label="정류장 닫기" onClick={onClose}>
          {route ? `${route.name} 노선 보기` : '✕'}
        </button>
      </header>
      {age > OLD_MS && <p className="old">{Math.floor(age / 60_000)}분 전에 받은 정보예요</p>}
      {chosen && (
        <NextBuses
          route={chosen}
          stopId={stop.id}
          buses={comingBuses(chosen, stop.id, index, view.positions.get(chosen.id), arrivals, now)}
          now={now}
          note={note}
          onBus={(plate) => onArrival({ route: chosen, plate })}
        />
      )}
      {chosen && rows.length > 0 && <h2>이 정류장에 오는 다른 버스</h2>}
      {!chosen && rows.length === 0 && <p className="empty">{note}</p>}
      <ul>
        {rows.map((row) => (
          <li key={row.key}>
            <button type="button" className="row" onClick={() => onArrival(row)}>
              <Badge route={row.route} />
              <span className="grow">
                <span className="line">
                  <b>{row.text}</b>
                  <span className="clock">{row.clock}</span>
                </span>
                <small>
                  {row.heading} 방면{row.lowFloor && ' · 저상버스'}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {arrivals && idle.length > 0 && (
        <>
          <h2>도착 예정이 없는 노선</h2>
          <div className="badges">
            {idle.map((other) => (
              <button type="button" key={other.id} onClick={() => onRoute(other)}>
                <Badge route={other} />
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}
