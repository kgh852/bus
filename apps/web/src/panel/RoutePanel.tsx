import type { Route, Stop } from '@bus/shared';
import type { CatalogIndex } from '../api/catalog.js';
import type { LiveView } from '../api/live.js';
import { Badge } from './Badge.js';
import { routeText } from './status.js';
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
          <small>{routeText(view.positions.get(route.id), now)}</small>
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
