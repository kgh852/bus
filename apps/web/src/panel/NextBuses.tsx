import type { Route } from '@bus/shared';
import { headingAt } from './arrivals.js';
import { Badge } from './Badge.js';
import { arrivalClock } from './clock.js';
import { type ComingBus, comingText, minutesApart } from './coming.js';

const MOST = 4;

interface Props {
  route: Route;
  stopId: string;
  buses: ComingBus[];
  now: number;
  note: string;
  onBus: (plate: string | null) => void;
}

export function NextBuses({ route, stopId, buses, now, note, onBus }: Props) {
  const apart = minutesApart(buses);
  return (
    <section className="next" aria-label={`${route.name}번 도착 정보`}>
      <p>
        <Badge route={route} />
        <span className="grow">
          {headingAt(route, stopId)} 방면
          {apart !== null && <small>지금 약 {apart}분 간격으로 와요</small>}
        </span>
      </p>
      <ol>
        {buses.slice(0, MOST).map((bus, i) => (
          <li key={bus.plate ?? i}>
            <button type="button" className="row" onClick={() => onBus(bus.plate)}>
              <span className="grow">
                {comingText(bus)}
                {bus.lowFloor && <small>저상버스</small>}
              </span>
              <span className="clock">{arrivalClock(bus, now)}</span>
            </button>
          </li>
        ))}
        {buses.length === 0 && <li className="empty">{note}</li>}
      </ol>
    </section>
  );
}
