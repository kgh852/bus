import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';
import type { Catalog } from '@bus/shared';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { createCatalog } from './catalog.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogService } from './catalog.service.js';

let current: Catalog | null;
let app: INestApplication;
let url: string;

@Module({
  controllers: [CatalogController],
  providers: [{ provide: CatalogService, useValue: { current: () => current } }],
})
class TestModule {}

beforeEach(async () => {
  current = createCatalog([], [{ id: 's', name: '산호', number: null, lat: 35.2, lng: 128.5 }]);
  app = await NestFactory.create(TestModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  url = `${await app.getUrl()}/api/catalog`;
});

afterEach(() => app.close());

it('sends the catalog compressed and with its version as ETag', async () => {
  const response = await fetch(url);
  expect(response.headers.get('content-encoding')).toBe('gzip');
  expect(response.headers.get('etag')).toBe(`"${current?.version}"`);
  expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
  expect(await response.json()).toEqual(current);
});

it('sends plain text to a client without gzip', async () => {
  const response = await fetch(url, { headers: { 'accept-encoding': 'identity' } });
  expect(response.headers.get('content-encoding')).toBeNull();
  expect(await response.json()).toEqual(current);
});

it.each(['', 'W/'])('answers 304 to a known version sent as %s"..."', async (prefix) => {
  const headers = { 'if-none-match': `${prefix}"${current?.version}"` };
  expect((await fetch(url, { headers })).status).toBe(304);
  expect((await fetch(url, { headers: { 'if-none-match': '"old"' } })).status).toBe(200);
});

it('answers 503 before there is a catalog', async () => {
  current = null;
  expect((await fetch(url)).status).toBe(503);
});
