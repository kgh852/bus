import type { Route } from '@bus/shared';
import { routeColor } from '../map/colors.js';

export function Badge({ route }: { route: Route }) {
  return (
    <span className="badge" data-color={routeColor(route.type)} ref={paint}>
      {route.name}
    </span>
  );
}

function paint(element: HTMLElement | null): void {
  if (element) element.style.backgroundColor = element.dataset.color ?? '';
}
