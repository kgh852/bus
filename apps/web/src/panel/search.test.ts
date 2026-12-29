import type { Catalog, Route, Stop } from '@bus/shared';
import { expect, it } from 'vitest';
import { nextStopNames, search } from './search.js';

const route = (name: string, stops: string[] = []): Route => ({
  id: `r${name}`,
  name,
  type: '',
  startName: '',
  endName: '',
  stops: stops.map((stopId, order) => ({ stopId, order, direction: 0 })),
});
const stop = (name: string, number: string | null): Stop => ({
  id: `s${number}`,
  name,
  number,
  lat: 35.2,
  lng: 128.6,
});
const catalog: Catalog = {
  version: 'v',
  routes: [route('1001'), route('2100'), route('100'), route('10'), route('BRT급행(6000)')],
  stops: [
    stop('산호시장입구', '312803'),
    stop('산호동 주민센터', '312900'),
    stop('창원역', '400101'),
  ],
};
const names = (text: string) => {
  const found = search(catalog, text);
  return [...found.routes, ...found.stops].map((entry) => entry.name);
};

it('puts the exact route first, then longer numbers', () => {
  expect(names('100')).toEqual(['100', '1001', '2100']);
});

it('finds stops by part of the name or by number', () => {
  expect(names('산호')).toEqual(['산호동 주민센터', '산호시장입구']);
  expect(names('시장')).toEqual(['산호시장입구']);
  expect(names('312803')).toEqual(['산호시장입구']);
});

it('ignores spaces and case', () => {
  expect(names(' 산호동주민 ')).toEqual(['산호동 주민센터']);
  expect(names('brt')).toEqual(['BRT급행(6000)']);
});

it('finds nothing for nothing', () => {
  expect(names('  ')).toEqual([]);
  expect(names('없는정류장')).toEqual([]);
});

it('gives at most 20 of each', () => {
  const many = { ...catalog, routes: Array.from({ length: 50 }, (_, i) => route(`1${i}`)) };
  expect(search(many, '1').routes).toHaveLength(20);
});

it('names the stop that follows', () => {
  const next = nextStopNames({ ...catalog, routes: [route('1', ['s312803', 's400101'])] });
  expect(next.get('s312803')).toBe('창원역');
  expect(next.has('s400101')).toBe(false);
});
