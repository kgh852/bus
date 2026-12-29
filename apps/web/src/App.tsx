import { useEffect, useState, useSyncExternalStore } from 'react';
import { fetchCatalog } from './api/catalog.js';
import { BusStore } from './api/store.js';
import { BusMap } from './map/BusMap.js';
import { StatusBar } from './panel/StatusBar.js';

const store = new BusStore(fetchCatalog, EventSource);

export function App() {
  const { view } = useSyncExternalStore(store.subscribe, store.read);
  const [buses, setBuses] = useState(0);

  useEffect(() => {
    store.start();
    return () => store.stop();
  }, []);

  return (
    <main>
      <BusMap store={store} onCount={setBuses} />
      <StatusBar view={view} buses={buses} />
    </main>
  );
}
