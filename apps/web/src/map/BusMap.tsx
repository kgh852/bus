import type { LatLng, RoutePath } from '@bus/shared';
import type { FeatureCollection } from 'geojson';
import {
  type ExpressionSpecification,
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibre,
  NavigationControl,
  type PointLike,
  setWorkerUrl,
} from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import type { CatalogIndex } from '../api/catalog.js';
import type { BusStore } from '../api/store.js';
import { loadBasemap } from './basemap.js';
import { type BusFeature, BusMotion } from './buses.js';
import { routeColor } from './colors.js';
import { arrowName, dotName, drawMissingIcon, pillName } from './icons.js';

setWorkerUrl(workerUrl);

const CITY: [number, number, number, number] = [128.52, 35.13, 128.73, 35.29];
const FRAME_MS = 100;
const NUMBERS_FROM_ZOOM = 12.5;
const STOPS_FROM_ZOOM = 12.5;
const STOP_NAMES_FROM_ZOOM = 13;
const ROUTE_STOPS_FROM_ZOOM = 10;
const ROUTE_STOP_NAMES_FROM_ZOOM = 10.5;
const CLOSE_ZOOM = 15.5;
const TOUCH_PIXELS = 12;
const NONE: FeatureCollection = { type: 'FeatureCollection', features: [] };

const OPACITY: ExpressionSpecification = [
  'case',
  ['get', 'faded'],
  0.12,
  ['==', ['get', 'kind'], 'real'],
  1,
  0.5,
];

const ON_TOP: ExpressionSpecification = ['case', ['get', 'chosen'], 1, 0];

export interface Move {
  routeId?: string;
  stopId?: string;
  plate?: string | null;
  at?: LatLng;
}

interface Props {
  store: BusStore;
  here: LatLng | null;
  move: Move | null;
  onBus: (routeId: string) => void;
  onStop: (stopId: string) => void;
  onCount: (buses: number) => void;
}

export function BusMap({ store, here, move, onBus, onStop, onCount }: Props) {
  const [drawn, setDrawn] = useState<{ map: MapLibre; motion: BusMotion } | null>(null);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stopped = false;
    let map: MapLibre | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;

    void loadBasemap().then((style) => {
      if (stopped || !container.current) return;
      const created = createMap(container.current, style);
      map = created;
      created.once('style.load', () => {
        addBusLayers(created);
        const motion = new BusMotion();
        const places = new Places(created);
        const draw = () => {
          if (document.hidden) return;
          places.draw(store);
          if (!store.read().paused) onCount(drawBuses(created, store, motion));
        };
        onChoice(created, onBus, onStop);
        setDrawn({ map: created, motion });
        draw();
        timer = setInterval(draw, FRAME_MS);
      });
    });

    return () => {
      stopped = true;
      clearInterval(timer);
      map?.remove();
    };
  }, [store, onCount, onBus, onStop]);

  useEffect(() => {
    drawn?.map.getSource<GeoJSONSource>('here')?.setData(here ? pointsOf([here]) : NONE);
  }, [drawn, here]);

  useEffect(() => {
    const { index } = store.read();
    if (drawn && index && move) go(drawn.map, drawn.motion, index, move);
  }, [drawn, store, move]);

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
  for (const id of ['line', 'stops', 'route-stops', 'stop', 'here', 'buses']) {
    map.addSource(id, { type: 'geojson', data: NONE });
  }
  map.addLayer({
    id: 'line',
    type: 'line',
    source: 'line',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': 0.45 },
  });
  addCircles(map, 'stops', '#7b8694', growing(STOPS_FROM_ZOOM, 2, 15, 5), STOPS_FROM_ZOOM);
  addCircles(
    map,
    'route-stops',
    '#14181f',
    growing(ROUTE_STOPS_FROM_ZOOM, 2, 14, 5),
    ROUTE_STOPS_FROM_ZOOM,
  );
  addCircles(map, 'stop', '#e07a00', 8, 0);
  addNames(map, 'stops', '#4a5461', STOP_NAMES_FROM_ZOOM);
  addNames(map, 'route-stops', '#14181f', ROUTE_STOP_NAMES_FROM_ZOOM);
  addNames(map, 'stop', '#a35800', 0);
  addCircles(map, 'here', '#0a84ff', 7, 0);
  const overlap = { 'icon-allow-overlap': true, 'icon-ignore-placement': true } as const;
  const bearing: ExpressionSpecification = ['coalesce', ['get', 'bearing'], 0];
  const turned = { 'icon-rotate': bearing, 'icon-rotation-alignment': 'map' } as const;
  map.addLayer({
    id: 'bus-dots',
    type: 'symbol',
    source: 'buses',
    maxzoom: NUMBERS_FROM_ZOOM,
    layout: { 'icon-image': ['get', 'dot'], 'symbol-sort-key': ON_TOP, ...turned, ...overlap },
    paint: { 'icon-opacity': OPACITY },
  });
  map.addLayer({
    id: 'bus-arrows',
    type: 'symbol',
    source: 'buses',
    minzoom: NUMBERS_FROM_ZOOM,
    filter: ['!=', ['get', 'bearing'], null],
    layout: { 'icon-image': ['get', 'arrow'], 'symbol-sort-key': ON_TOP, ...turned, ...overlap },
    paint: { 'icon-opacity': OPACITY },
  });
  map.addLayer({
    id: 'bus-numbers',
    type: 'symbol',
    source: 'buses',
    minzoom: NUMBERS_FROM_ZOOM,
    layout: { 'icon-image': ['get', 'pill'], 'symbol-sort-key': ON_TOP, ...overlap },
    paint: { 'icon-opacity': OPACITY },
  });
}

function growing(zoom: number, radius: number, laterZoom: number, laterRadius: number) {
  const steps = ['interpolate', ['linear'], ['zoom'], zoom, radius, laterZoom, laterRadius];
  return steps as ExpressionSpecification;
}

function namesOf(source: string): string {
  return `${source}-names`;
}

function addNames(map: MapLibre, places: string, color: string, minzoom: number): void {
  const source = namesOf(places);
  map.addSource(source, { type: 'geojson', data: NONE });
  map.addLayer({
    id: source,
    type: 'symbol',
    source,
    minzoom,
    layout: {
      'text-field': ['get', 'name'],
      'text-font': ['Noto Sans Regular'],
      'text-size': 13,
      'text-anchor': 'top',
      'text-offset': [0, 0.7],
      'text-padding': 4,
    },
    paint: { 'text-color': color, 'text-halo-color': '#ffffff', 'text-halo-width': 2 },
  });
}

function addCircles(
  map: MapLibre,
  id: string,
  color: string,
  radius: number | ExpressionSpecification,
  minzoom: number,
) {
  map.addLayer({
    id,
    type: 'circle',
    source: id,
    minzoom,
    paint: {
      'circle-radius': radius,
      'circle-color': '#ffffff',
      'circle-stroke-color': color,
      'circle-stroke-width': typeof radius === 'number' ? radius / 2 : 2,
    },
  });
}

function pointsOf(places: (LatLng & { id?: string; name?: string })[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: places.map(({ id, name, lat, lng }) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lng, lat] },
      properties: { id, name },
    })),
  };
}

function lineOf(path: RoutePath, color: string): FeatureCollection {
  const coordinates = path.points.map(({ lat, lng }) => [lng, lat]);
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: { color } },
    ],
  };
}

class Places {
  private index: CatalogIndex | null = null;
  private routeId: string | null = null;
  private stopId: string | null = null;

  constructor(private readonly map: MapLibre) {}

  draw(store: BusStore): void {
    const { index, selection } = store.read();
    if (!index) return;
    const renewed = index !== this.index;
    if (renewed) this.set('stops', pointsOf(index.catalog.stops));
    if (renewed || selection.routeId !== this.routeId) this.drawRoute(index, selection.routeId);
    if (renewed || selection.stopId !== this.stopId) {
      const stop = index.stops.get(selection.stopId ?? '');
      this.set('stop', stop ? pointsOf([stop]) : NONE);
    }
    this.index = index;
    this.routeId = selection.routeId;
    this.stopId = selection.stopId;
  }

  private drawRoute(index: CatalogIndex, routeId: string | null): void {
    const route = index.routes.get(routeId ?? '');
    const path = index.paths.get(routeId ?? '');
    const stops = route?.stops.flatMap(({ stopId }) => index.stops.get(stopId) ?? []);
    this.set('line', route && path ? lineOf(path, routeColor(route.type)) : NONE);
    this.set('route-stops', stops ? pointsOf(stops) : NONE);
  }

  private set(source: string, data: FeatureCollection): void {
    this.map.getSource<GeoJSONSource>(source)?.setData(data);
    this.map.getSource<GeoJSONSource>(namesOf(source))?.setData(data);
  }
}

const BUS_LAYERS = ['bus-numbers', 'bus-dots'];
const STOP_LAYERS = ['stop', 'route-stops', 'stops'];

function onChoice(
  map: MapLibre,
  onBus: (routeId: string) => void,
  onStop: (stopId: string) => void,
): void {
  map.on('click', ({ point }) => {
    const box: [PointLike, PointLike] = [
      [point.x - TOUCH_PIXELS, point.y - TOUCH_PIXELS],
      [point.x + TOUCH_PIXELS, point.y + TOUCH_PIXELS],
    ];
    const buses = map.queryRenderedFeatures(box, { layers: BUS_LAYERS });
    const clear = buses.find((bus) => !bus.properties.faded);
    if (clear) return onBus(String(clear.properties.routeId));
    const stop = map.queryRenderedFeatures(box, { layers: STOP_LAYERS })[0];
    if (stop) return onStop(String(stop.properties.id));
    if (buses[0]) onBus(String(buses[0].properties.routeId));
  });
  map.on('mousemove', ({ point }) => {
    const over = map.queryRenderedFeatures(point, { layers: [...BUS_LAYERS, ...STOP_LAYERS] });
    map.getCanvas().style.cursor = over.length > 0 ? 'pointer' : '';
  });
}

function go(map: MapLibre, motion: BusMotion, index: CatalogIndex, move: Move): void {
  const { routeId = '', stopId = '', plate } = move;
  const padding = panelPadding(map);
  const point =
    move.at ?? index.stops.get(stopId) ?? (plate ? motion.find(routeId, plate) : undefined);
  if (point) {
    const zoom = Math.max(map.getZoom(), CLOSE_ZOOM);
    const { top, right, bottom, left } = padding;
    const offset: PointLike = [(left - right) / 2, (top - bottom) / 2];
    map.easeTo({ center: [point.lng, point.lat], zoom, offset });
    return;
  }
  const path = index.paths.get(routeId);
  if (!path) return;
  const bounds = new LngLatBounds();
  for (const { lat, lng } of path.points) bounds.extend([lng, lat]);
  map.fitBounds(bounds, { padding });
}

function panelPadding(map: MapLibre) {
  const { clientWidth, clientHeight } = map.getContainer();
  const edge = 40;
  if (clientWidth > 720) return { top: edge, right: edge, bottom: 80, left: 400 };
  return { top: clientHeight * 0.52, right: edge, bottom: 110, left: edge };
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
