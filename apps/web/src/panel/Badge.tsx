import type { Route } from '@bus/shared';
import { routeColor } from '../map/colors.js';

export function Badge({ route }: { route: Route }) {
  const [name, ...detail] = route.name.split(/(?=\()/);
  return (
    <span className="badge" data-color={routeColor(route.type)} ref={paint}>
      {name}
      {detail.length > 0 && <wbr />}
      {detail}
    </span>
  );
}

function paint(element: HTMLElement | null): void {
  if (element) element.style.backgroundColor = element.dataset.color ?? '';
}
