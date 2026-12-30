import type { LatLng, Route, Stop } from '@bus/shared';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { fetchCatalog } from './api/catalog.js';
import type { Selection } from './api/live.js';
import { BusStore } from './api/store.js';
import { BusMap, type Move } from './map/BusMap.js';
import { nearbyStops } from './map/nearby.js';
import type { ArrivalRow } from './panel/arrivals.js';
import { NearbyStops, SearchResults } from './panel/lists.js';
import { RoutePanel } from './panel/RoutePanel.js';
import { stopsAt } from './panel/coming.js';
import { StatusBar } from './panel/StatusBar.js';
import { StopPanel } from './panel/StopPanel.js';
import { type IdleWatch, watchIdle } from './session/idle.js';
import { readSelection, selectionUrl } from './session/url.js';

const store = new BusStore(fetchCatalog, EventSource);
const NOWHERE = { routeId: null, stopId: null };

function chosenRouteAt(stopId: string): string | null {
  const { index, selection } = store.read();
  const route = index?.routes.get(selection.routeId ?? '');
  return route && stopsAt(route, stopId) ? route.id : null;
}

export function App() {
  const { index, view, selection, paused } = useSyncExternalStore(store.subscribe, store.read);
  const [buses, setBuses] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [here, setHere] = useState<LatLng | null>(null);
  const [listing, setListing] = useState(false);
  const [problem, setProblem] = useState('');
  const [move, setMove] = useState<Move | null>(null);
  const idle = useRef<IdleWatch | null>(null);

  useEffect(() => {
    const readUrl = () => store.select(readSelection(location.search));
    readUrl();
    store.start();
    idle.current = watchIdle(
      () => store.pause(),
      () => store.resume(),
    );
    window.addEventListener('popstate', readUrl);
    return () => {
      window.removeEventListener('popstate', readUrl);
      idle.current?.stop();
      store.stop();
    };
  }, []);

  const loaded = index !== null;
  useEffect(() => {
    if (!loaded) return;
    const { routeId, stopId } = store.read().selection;
    if (stopId) setMove({ stopId });
    else if (routeId) setMove({ routeId });
  }, [loaded]);

  useEffect(() => {
    if (loaded && selectionUrl(selection) !== (location.search || '/')) {
      history.replaceState(null, '', selectionUrl(selection));
    }
  }, [loaded, selection]);

  const choose = useCallback((wanted: Selection, next?: Move) => {
    setText('');
    setListing(false);
    setProblem('');
    const url = selectionUrl(wanted);
    if (url !== (location.search || '/')) history.pushState(null, '', url);
    store.select(wanted);
    if (next) setMove(next);
  }, []);

  const chooseBus = useCallback((routeId: string) => choose({ routeId, stopId: null }), [choose]);
  const chooseStop = useCallback(
    (stopId: string) => choose({ routeId: chosenRouteAt(stopId), stopId }),
    [choose],
  );
  const openStop = (stop: Stop) =>
    choose({ routeId: chosenRouteAt(stop.id), stopId: stop.id }, { stopId: stop.id });
  const openRoute = (route: Route) =>
    choose({ routeId: route.id, stopId: null }, { routeId: route.id });
  const openArrival = ({ route, plate }: Pick<ArrivalRow, 'route' | 'plate'>) =>
    choose({ routeId: route.id, stopId: selection.stopId }, { routeId: route.id, plate });

  const locate = () => {
    setProblem('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const at = { lat: coords.latitude, lng: coords.longitude };
        setText('');
        setHere(at);
        setListing(true);
        setMove({ at });
      },
      () => setProblem('위치를 확인할 수 없어요. 브라우저의 위치 권한을 확인해 주세요.'),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  };

  const route = index?.routes.get(selection.routeId ?? '');
  const stop = index?.stops.get(selection.stopId ?? '');

  const details = () => {
    if (!index) return text && <p className="empty">노선과 정류장을 불러오는 중</p>;
    if (text.trim()) {
      return <SearchResults text={text} index={index} onRoute={openRoute} onStop={openStop} />;
    }
    if (listing && here) {
      return (
        <NearbyStops nearby={nearbyStops(index.catalog, here)} index={index} onStop={openStop} />
      );
    }
    if (stop) {
      return (
        <StopPanel
          stop={stop}
          route={route}
          index={index}
          view={view}
          onArrival={openArrival}
          onRoute={(chosen) => choose({ routeId: chosen.id, stopId: stop.id })}
          onClose={() => choose({ routeId: selection.routeId, stopId: null })}
        />
      );
    }
    if (route) {
      return (
        <RoutePanel
          route={route}
          index={index}
          view={view}
          onStop={openStop}
          onClose={() => choose(NOWHERE)}
        />
      );
    }
    return null;
  };

  return (
    <main>
      <BusMap
        store={store}
        here={here}
        move={move}
        onCount={setBuses}
        onBus={chooseBus}
        onStop={chooseStop}
      />
      <section className="panel" aria-label="검색과 도착 정보">
        <div className="search">
          <input
            type="search"
            value={text}
            placeholder="노선 번호나 정류장 검색"
            aria-label="노선 번호나 정류장 검색"
            autoComplete="off"
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && setText('')}
          />
          <button type="button" onClick={locate}>
            내 위치
          </button>
        </div>
        {problem && (
          <p className="empty" role="alert">
            {problem}
          </p>
        )}
        <div className="details">{details()}</div>
      </section>
      <StatusBar view={view} buses={buses} routes={index?.routes.size ?? 0} />
      {paused && (
        <div className="paused" role="alertdialog" aria-label="멈춤">
          <p>오래 움직임이 없어서 위치 받기를 멈췄어요</p>
          <button type="button" autoFocus onClick={() => idle.current?.resume()}>
            계속 보기
          </button>
        </div>
      )}
    </main>
  );
}
