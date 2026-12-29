import { useEffect, useState } from 'react';
import type { LiveView } from '../api/live.js';
import { statusText } from './status.js';

export function StatusBar({ view, buses }: { view: LiveView; buses: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const { summary, note } = statusText(view, buses, now + view.clockOffset);
  return (
    <footer className="status">
      <strong>{summary}</strong>
      <span role="status">{note}</span>
    </footer>
  );
}
