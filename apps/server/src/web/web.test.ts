import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { serveWeb } from './web.js';

@Controller('api/thing')
class ThingController {
  @Get()
  thing() {
    return { ok: true };
  }
}

@Module({ controllers: [ThingController] })
class TestModule {}

let app: NestExpressApplication;
let url: string;
let dir: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'bus-web-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<h1>map</h1>');
  writeFileSync(join(dir, 'assets', 'index-abc.js'), 'let a;');
  writeFileSync(join(dir, '.secret'), 'x');
  app = await NestFactory.create<NestExpressApplication>(TestModule, { logger: false });
  serveWeb(app, dir);
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
});

afterEach(async () => {
  await app.close();
  rmSync(dir, { recursive: true });
});

it('serves the page fresh and its assets for a year', async () => {
  const page = await fetch(`${url}/?route=r1`);
  expect(await page.text()).toBe('<h1>map</h1>');
  expect(page.headers.get('cache-control')).toBe('no-cache');
  const asset = await fetch(`${url}/assets/index-abc.js`);
  expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
});

it('limits what the page may load, everywhere', async () => {
  for (const path of ['/', '/api/thing', '/missing']) {
    const { headers } = await fetch(url + path);
    const policy = headers.get('content-security-policy') ?? '';
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self';");
    expect(policy).toContain("connect-src 'self' https://tiles.openfreemap.org;");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain('unsafe');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('permissions-policy')).toBe('geolocation=(self)');
  }
});

it('does not serve hidden or outside files', async () => {
  expect((await fetch(`${url}/.secret`)).status).toBe(404);
  expect((await fetch(`${url}/..%2f..%2fpackage.json`)).status).toBeGreaterThanOrEqual(400);
});
