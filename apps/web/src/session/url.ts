import type { Selection } from '../api/live.js';

export function readSelection(query: string): Selection {
  const parameters = new URLSearchParams(query);
  return { routeId: parameters.get('route') || null, stopId: parameters.get('stop') || null };
}

export function selectionUrl({ routeId, stopId }: Selection): string {
  const parameters = new URLSearchParams();
  if (routeId) parameters.set('route', routeId);
  if (stopId) parameters.set('stop', stopId);
  return parameters.size > 0 ? `?${parameters}` : '/';
}
