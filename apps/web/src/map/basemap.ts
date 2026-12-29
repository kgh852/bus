import type { StyleSpecification } from 'maplibre-gl';

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const TIMEOUT_MS = 5_000;
const KOREAN_NAME = ['coalesce', ['get', 'name:ko'], ['get', 'name']];

const EMPTY: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef0f2' } }],
};

export async function loadBasemap(): Promise<StyleSpecification> {
  try {
    const response = await fetch(STYLE_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return EMPTY;
    return inKorean((await response.json()) as StyleSpecification);
  } catch {
    return EMPTY;
  }
}

function inKorean(style: StyleSpecification): StyleSpecification {
  const layers = style.layers.map((layer) => {
    if (layer.type !== 'symbol') return layer;
    const field = JSON.stringify(layer.layout?.['text-field'] ?? '');
    if (!field.includes('name')) return layer;
    return { ...layer, layout: { ...layer.layout, 'text-field': KOREAN_NAME } } as typeof layer;
  });
  return { ...style, layers };
}
