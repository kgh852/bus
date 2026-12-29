import type { LiveView } from '../api/live.js';
import { statusText } from './status.js';
import { useNow } from './useNow.js';

export function StatusBar({ view, buses }: { view: LiveView; buses: number }) {
  const now = useNow();
  const { summary, note } = statusText(view, buses, now + view.clockOffset);
  return (
    <footer className="status">
      <strong>{summary}</strong>
      <span role="status">{note}</span>
    </footer>
  );
}
