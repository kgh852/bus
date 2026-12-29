import type { Route, RoutePositions, Stop } from '@bus/shared';
import type { CatalogIndex } from '../api/catalog.js';
import type { LiveView } from '../api/live.js';
import { Badge } from './Badge.js';
import { ago } from './status.js';
import { useNow } from './useNow.js';

interface Props {
  route: Route;
  index: CatalogIndex;
  view: LiveView;
  onStop: (stop: Stop) => void;
  onClose: () => void;
}

export function RoutePanel({ route, index, view, onStop, onClose }: Props) {
  const now = useNow() + view.clockOffset;
  return (
    <>
      <header>
        <Badge route={route} />
        <h1>
          {route.startName} ↔ {route.endName}
          <small>{running(view.positions.get(route.id), now)}</small>
        </h1>
        <button type="button" className="close" aria-label="노선 닫기" onClick={onClose}>
          ✕
        </button>
      </header>
      <ol>
        {route.stops.map(({ stopId, order, direction }, i) => {
          const stop = index.stops.get(stopId);
          const turns = route.stops[i - 1]?.direction !== direction;
          return (
            stop && (
              <li key={order}>
                {turns && <h2>{direction === 1 ? route.startName : route.endName} 방면</h2>}
                <button type="button" className="row" onClick={() => onStop(stop)}>
                  <span className="grow">{stop.name}</span>
                  <small>{stop.number}</small>
                </button>
              </li>
            )
          );
        })}
      </ol>
    </>
  );
}

function running(positions: RoutePositions | undefined, now: number): string {
  if (!positions) return '버스 위치를 불러오는 중';
  const { buses, fetchedAt } = positions;
  if (buses.length === 0) return '지금 운행 중인 버스가 없어요';
  return `운행 중 ${buses.length}대 · ${ago(Math.max(0, now - fetchedAt))} 위치`;
}
