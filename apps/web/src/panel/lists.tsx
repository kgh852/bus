import type { Route, Stop } from '@bus/shared';
import type { ReactNode } from 'react';
import type { CatalogIndex } from '../api/catalog.js';
import type { NearbyStop } from '../map/nearby.js';
import { Badge } from './Badge.js';
import { search } from './search.js';

interface Choices {
  index: CatalogIndex;
  onRoute: (route: Route) => void;
  onStop: (stop: Stop) => void;
}

export function SearchResults({ text, index, onRoute, onStop }: Choices & { text: string }) {
  const { routes, stops } = search(index.catalog, text);
  if (routes.length + stops.length === 0) {
    return <p className="empty">‘{text.trim()}’에 맞는 노선이나 정류장이 없어요</p>;
  }
  return (
    <>
      {routes.length > 0 && <h2>노선</h2>}
      <ul>
        {routes.map((route) => (
          <li key={route.id}>
            <button type="button" className="row" onClick={() => onRoute(route)}>
              <Badge route={route} />
              <span className="grow">
                {route.startName} ↔ {route.endName}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {stops.length > 0 && <h2>정류장</h2>}
      <ul>
        {stops.map((stop) => (
          <StopRow key={stop.id} stop={stop} index={index} onStop={onStop} />
        ))}
      </ul>
    </>
  );
}

interface NearbyProps extends Pick<Choices, 'index' | 'onStop'> {
  nearby: NearbyStop[];
}

export function NearbyStops({ nearby, index, onStop }: NearbyProps) {
  if (nearby.length === 0) return <p className="empty">500m 안에 정류장이 없어요</p>;
  return (
    <>
      <h2>가까운 정류장</h2>
      <ul>
        {nearby.map(({ stop, metres }) => (
          <StopRow key={stop.id} stop={stop} index={index} onStop={onStop}>
            {Math.round(metres)}m
          </StopRow>
        ))}
      </ul>
    </>
  );
}

interface StopRowProps extends Pick<Choices, 'index' | 'onStop'> {
  stop: Stop;
  children?: ReactNode;
}

function StopRow({ stop, index, onStop, children }: StopRowProps) {
  return (
    <li>
      <button type="button" className="row" onClick={() => onStop(stop)}>
        <span className="grow">
          {stop.name}
          <small>{stopDetail(stop, index)}</small>
        </span>
        {children}
      </button>
    </li>
  );
}

export function stopDetail(stop: Stop, index: CatalogIndex): string {
  const next = index.nextStops.get(stop.id);
  return [stop.number, next && `${next} 방면`].filter(Boolean).join(' · ');
}
