import type { LiveView } from '../api/live.js';
import { statusText } from './status.js';
import { useNow } from './useNow.js';

interface Props {
  view: LiveView;
  buses: number | null;
  routes: number;
}

export function StatusBar({ view, buses, routes }: Props) {
  const now = useNow();
  const { summary, note } = statusText(view, buses, routes, now + view.clockOffset);
  return (
    <footer className="status">
      <strong>{summary}</strong>
      <span role="status">{note}</span>
    </footer>
  );
}
