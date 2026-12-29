import type { Route, Stop } from '@bus/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, TEST_DATABASE_URL, type TestDatabase } from '../testing/database.js';
import { createCatalog } from './catalog.js';
import { CatalogStore } from './catalog.store.js';

const stop = (id: string): Stop => ({
  id,
  name: `정류장 ${id}`,
  number: null,
  lat: 35.2,
  lng: 128.6,
});
const route = (id: string, stopIds: string[]): Route => ({
  id,
  name: id,
  type: '일반버스',
  startName: 'a',
  endName: 'b',
  stops: stopIds.map((stopId, i) => ({ stopId, order: i * 3 + 1, direction: i === 0 ? 0 : 1 })),
});

describe.skipIf(!TEST_DATABASE_URL)('CatalogStore', () => {
  let database: TestDatabase;
  let store: CatalogStore;

  beforeEach(async () => {
    database = await createTestDatabase();
    store = new CatalogStore(database.url);
  });

  afterEach(async () => {
    await store.close();
    await database.drop();
  });

  it('is empty at first', async () => {
    expect(await store.load()).toBeNull();
  });

  it('gives back what was stored, in order', async () => {
    const catalog = createCatalog(
      [route('100', ['s2', 's1', 's2']), route('53', ['s1', 's3'])],
      [stop('s1'), stop('s2'), { ...stop('s3'), number: '312803' }],
    );
    await store.replace(catalog);
    expect(await store.load()).toEqual(catalog);
  });

  it('replaces everything', async () => {
    await store.replace(createCatalog([route('100', ['s1', 's2'])], [stop('s1'), stop('s2')]));
    const next = createCatalog([route('53', ['s3', 's4'])], [stop('s3'), stop('s4')]);
    await store.replace(next);
    expect(await store.load()).toEqual(next);
  });

  it('keeps the old catalog when replacing breaks halfway', async () => {
    const old = createCatalog([route('100', ['s1', 's2'])], [stop('s1'), stop('s2')]);
    await store.replace(old);
    const broken = { version: 'x', routes: [route('53', ['s3', 'missing'])], stops: [stop('s3')] };
    await expect(store.replace(broken)).rejects.toThrow();
    expect(await store.load()).toEqual(old);
  });

  it('survives the server closing its connections', async () => {
    await store.load();
    await database.query(
      `select pg_terminate_backend(pid) from pg_stat_activity where datname = '${database.name}'`,
    );
    await new Promise((done) => setTimeout(done, 100));
    expect(await store.load()).toBeNull();
  });
});
