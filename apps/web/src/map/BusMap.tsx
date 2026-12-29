import type { FeatureCollection } from 'geojson';
import {
  type ExpressionSpecification,
  type GeoJSONSource,
  Map as MapLibre,
  NavigationControl,
  setWorkerUrl,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'react';
import type { BusStore } from '../api/store.js';
import { loadBasemap } from './basemap.js';
import { type BusFeature, BusMotion } from './buses.js';
import { routeColor } from './colors.js';
import { arrowName, dotName, drawMissingIcon, pillName } from './icons.js';

setWorkerUrl(workerUrl);

const CITY: [number, number, number, number] = [128.52, 35.13, 128.73, 35.29];
const FRAME_MS = 100;
const NUMBERS_FROM_ZOOM = 12.5;
const NONE: FeatureCollection = { type: 'FeatureCollection', features: [] };

const OPACITY: ExpressionSpecification = [
  'case',
  ['get', 'faded'],
  0.12,
  ['==', ['get', 'kind'], 'real'],
  1,
  0.5,
];

interface Props {
  store: BusStore;
  onCount: (buses: number) => void;
}

export function BusMap({ store, onCount }: Props) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stopped = false;
    let map: MapLibre | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;

    void loadBasemap().then((style) => {
      if (stopped || !container.current) return;
      const created = createMap(container.current, style);
      map = created;
      created.on('load', () => {
        addBusLayers(created);
        const motion = new BusMotion();
        const draw = () => {
          if (document.hidden) return;
          onCount(drawBuses(created, store, motion));
        };
        draw();
        timer = setInterval(draw, FRAME_MS);
      });
    });

    return () => {
      stopped = true;
      clearInterval(timer);
      map?.remove();
    };
  }, [store, onCount]);

  return <div ref={container} className="map" />;
}

function createMap(container: HTMLElement, style: Awaited<ReturnType<typeof loadBasemap>>) {
  const map = new MapLibre({
    container,
    style,
    bounds: CITY,
    minZoom: 8,
    maxZoom: 18,
    dragRotate: false,
    pitchWithRotate: false,
    attributionControl: { compact: true },
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right');
  map.setMissingStyleImageResolver((id) => drawMissingIcon(map, id));
  return map;
}

function addBusLayers(map: MapLibre): void {
  map.addSource('buses', { type: 'geojson', data: NONE });
  const overlap = { 'icon-allow-overlap': true, 'icon-ignore-placement': true } as const;
  const bearing: ExpressionSpecification = ['coalesce', ['get', 'bearing'], 0];
  const turned = { 'icon-rotate': bearing, 'icon-rotation-alignment': 'map' } as const;
  map.addLayer({
    id: 'bus-dots',
    type: 'symbol',
    source: 'buses',
    maxzoom: NUMBERS_FROM_ZOOM,
    layout: { 'icon-image': ['get', 'dot'], ...turned, ...overlap },
    paint: { 'icon-opacity': OPACITY },
  });
  map.addLayer({
    id: 'bus-arrows',
    type: 'symbol',
    source: 'buses',
    minzoom: NUMBERS_FROM_ZOOM,
    filter: ['!=', ['get', 'bearing'], null],
    layout: { 'icon-image': ['get', 'arrow'], ...turned, ...overlap },
    paint: { 'icon-opacity': OPACITY },
  });
  map.addLayer({
    id: 'bus-numbers',
    type: 'symbol',
    source: 'buses',
    minzoom: NUMBERS_FROM_ZOOM,
    layout: { 'icon-image': ['get', 'pill'], ...overlap },
    paint: { 'icon-opacity': OPACITY },
  });
}

function drawBuses(map: MapLibre, store: BusStore, motion: BusMotion): number {
  const { index, view, selection } = store.read();
  if (!index) return 0;
  const features = motion.features(view, index, selection, Date.now() + view.clockOffset);
  map.getSource<GeoJSONSource>('buses')?.setData({
    type: 'FeatureCollection',
    features: features.map(withIcons),
  });
  return features.length;
}

function withIcons(feature: BusFeature) {
  const { routeName, routeType } = feature.properties;
  const color = routeColor(routeType);
  const icons = {
    pill: pillName(routeName, color),
    arrow: arrowName(color),
    dot: dotName(color),
  };
  return { ...feature, properties: { ...feature.properties, ...icons } };
}
