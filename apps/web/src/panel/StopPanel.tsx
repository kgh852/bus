import type { Route, Stop } from '@bus/shared';
import type { CatalogIndex } from '../api/catalog.js';
import type { LiveView } from '../api/live.js';
import { type ArrivalRow, arrivalRows } from './arrivals.js';
import { Badge } from './Badge.js';
import { stopDetail } from './lists.js';
import { arrivalsNote } from './status.js';
import { useNow } from './useNow.js';

const OLD_MS = 90_000;

interface Props {
  stop: Stop;
  route: Route | undefined;
  index: CatalogIndex;
  view: LiveView;
  onArrival: (arrival: ArrivalRow) => void;
  onClose: () => void;
}

export function StopPanel({ stop, route, index, view, onArrival, onClose }: Props) {
  const now = useNow() + view.clockOffset;
  const { arrivals } = view;
  const rows = arrivals ? arrivalRows(arrivals, index, now) : [];
  const age = arrivals ? now - arrivals.fetchedAt : 0;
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
      {rows.length === 0 && (
        <p className="empty">{arrivalsNote(arrivals, view.status?.arrivals ?? true, now)}</p>
      )}
      <ul>
        {rows.map((row) => (
          <li key={row.key}>
            <button type="button" className="row" onClick={() => onArrival(row)}>
              <Badge route={row.route} />
              <span className="grow">
                <b>{row.text}</b>
                <small>
                  {row.heading} 방면{row.lowFloor && ' · 저상버스'}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
