import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const required = { BUS_TAGO_KEY: 'key', BUS_DATABASE_URL: 'postgres://bus:bus@db:5432/bus' };

describe('loadConfig', () => {
  it('reports every problem at once', () => {
    expect(() => loadConfig({})).toThrow(/BUS_TAGO_KEY[\s\S]*BUS_DATABASE_URL/);
  });

  it('has production defaults', () => {
    expect(loadConfig(required)).toEqual({
      tagoKey: 'key',
      tagoUrl: 'https://apis.data.go.kr/1613000',
      databaseUrl: required.BUS_DATABASE_URL,
      port: 8080,
      opsPort: 9090,
      trustedProxies: 0,
      cityCode: '38010',
      sweepMs: 180_000,
      focusMs: 5_000,
      logLevel: 'info',
    });
  });

  it('reads durations in seconds and minutes', () => {
    const config = loadConfig({ ...required, BUS_SWEEP_INTERVAL: '1m', BUS_FOCUS_INTERVAL: '15s' });
    expect([config.sweepMs, config.focusMs]).toEqual([60_000, 15_000]);
  });

  it.each([
    ['BUS_TAGO_URL', 'apis.data.go.kr'],
    ['BUS_TAGO_URL', 'http://apis.data.go.kr/1613000'],
    ['BUS_TAGO_URL', 'http://10.0.0.1'],
    ['BUS_TAGO_URL', 'http://[2001:db8::1]'],
    ['BUS_PORT', '0'],
    ['BUS_PORT', '65536'],
    ['BUS_PORT', 'abc'],
    ['BUS_PORT', '9090'],
    ['BUS_TRUSTED_PROXIES', '-1'],
    ['BUS_CITY_CODE', 'changwon'],
    ['BUS_SWEEP_INTERVAL', '3'],
    ['BUS_SWEEP_INTERVAL', '3h'],
    ['BUS_FOCUS_INTERVAL', '4s'],
    ['BUS_LOG_LEVEL', 'loud'],
  ])('rejects %s=%s', (name, value) => {
    expect(() => loadConfig({ ...required, [name]: value })).toThrow(name);
  });

  it('sends the key unencrypted only to this machine or a local name', () => {
    for (const url of ['http://localhost:9', 'http://127.0.0.1:9', 'http://fake-tago:9']) {
      expect(loadConfig({ ...required, BUS_TAGO_URL: url }).tagoUrl).toBe(url);
    }
  });

  it('keeps secret values out of errors', () => {
    const load = () => loadConfig({ ...required, BUS_DATABASE_URL: 'mysql://bus:hunter2@db/bus' });
    expect(load).toThrow('BUS_DATABASE_URL');
    expect(load).not.toThrow('hunter2');
  });

  it.each(['.env.example', 'docs/config.md'])('matches the names in %s', (file) => {
    const asked = new Set<string>();
    const env = new Proxy<Record<string, string>>(required, {
      get: (target, name: string) => {
        asked.add(name);
        return target[name];
      },
    });
    loadConfig(env);
    const text = readFileSync(new URL(`../../../../${file}`, import.meta.url), 'utf8');
    expect(new Set(text.match(/BUS_[A-Z_]+/g))).toEqual(asked);
  });
});
