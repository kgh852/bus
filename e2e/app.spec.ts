import { expect, type Page, test } from '@playwright/test';
import type { Call } from './fake-tago.ts';

const FAKE = process.env.E2E_FAKE_URL ?? 'http://127.0.0.1:18099';
const KEY = 'e2e-secret-key';
const CENTRE_BESIDE_PANEL = { x: 820, y: 380 };

const calls = async (): Promise<Call[]> => (await fetch(`${FAKE}/calls`)).json();
const summary = (page: Page) => page.locator('.status strong');
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const quiet = async () => {
  const before = (await calls()).length;
  await wait(8_000);
  return (await calls()).length === before;
};

test.beforeEach(async ({ context }) => {
  await context.route('https://tiles.openfreemap.org/**', (route) => route.abort());
});

test('shows every bus, without the key anywhere', async ({ page }) => {
  const bodies: Promise<string>[] = [];
  page.on('response', (response) => {
    if (!response.url().includes('/api/live')) bodies.push(response.text().catch(() => ''));
  });
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  await page.goto('/');
  await expect(summary(page)).toContainText('버스 3대');
  await expect(page).toHaveTitle('실시간 창원 버스');
  await expect(page.locator('.status span')).toBeHidden();
  const live = await page.evaluate(async () => {
    const reader = (await fetch('/api/live')).body?.getReader();
    const first = await reader?.read();
    await reader?.cancel();
    return new TextDecoder().decode(first?.value);
  });
  expect(live).toContain('snapshot');
  for (const text of [live, await page.content(), ...(await Promise.all(bodies))]) {
    expect(text).not.toContain(KEY);
  }
  expect(problems).toEqual([]);
});

test('shows buses while the background hangs', async ({ page }) => {
  await page.route('https://tiles.openfreemap.org/**', async (route) => {
    if (!route.request().url().includes('/styles/')) return;
    const tiles = ['https://tiles.openfreemap.org/{z}/{x}/{y}.pbf'];
    const layer = { id: 'roads', type: 'line', source: 'map', 'source-layer': 'roads' };
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { version: 8, sources: { map: { type: 'vector', tiles } }, layers: [layer] },
    });
  });
  await page.goto('/');
  await expect(summary(page)).toContainText('버스 3대');
});

test('keeps a chosen route real, every 5 seconds', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('searchbox').fill('100');
  await page.locator('.details button').first().click();
  await expect(page).toHaveURL(/\?route=R100$/);
  await expect(page.locator('h1 small')).toHaveText(/^운행 중 2대 · \d초 전 위치$/);
  const from = Date.now();
  await wait(17_000);
  const times = (await calls())
    .filter((call) => call.id === 'R100' && call.operation === 'GetRouteAcctoBusLcList')
    .map((call) => call.at)
    .filter((at) => at >= from);
  expect(times.length).toBeGreaterThanOrEqual(3);
  expect(times.length).toBeLessThanOrEqual(4);
  await expect(page.locator('h1 small')).toHaveText(/^운행 중 2대 · \d초 전 위치$/);
});

test('shows arrivals at a stop, and goes back', async ({ page }) => {
  await page.goto('/?route=R100');
  await page.getByRole('button', { name: /^100번길 4/ }).click();
  await expect(page).toHaveURL(/\?route=R100&stop=S1003$/);
  const rows = page.locator('.details ul .row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('곧 도착');
  await expect(rows.nth(1)).toContainText('6분 · 4정거장 전');
  await expect(rows.nth(1)).toContainText('저상버스');
  await page.goBack();
  await expect(page.locator('h1')).toContainText('서쪽 종점 ↔ 동쪽 종점');
});

test('opens a stop by clicking it on the map', async ({ page }) => {
  await page.goto('/?stop=S3003');
  await expect(page.locator('h1')).toContainText('300번길 4');
  await wait(2_000);
  await page.getByRole('button', { name: '정류장 닫기' }).click();
  await expect(page.locator('h1')).toHaveCount(0);
  await page.locator('canvas').click({ position: CENTRE_BESIDE_PANEL });
  await expect(page).toHaveURL(/\?stop=S3003$/);
});

test('stops asking when nobody looks, and goes on when asked', async ({ page }) => {
  await page.clock.install();
  await page.goto('/?route=R100');
  await expect(summary(page)).toContainText('버스 3대');
  await page.clock.fastForward('10:01');
  const resume = page.getByRole('button', { name: '계속 보기' });
  await expect(resume).toBeVisible();
  await expect.poll(quiet, { timeout: 30_000 }).toBe(true);
  const before = (await calls()).length;
  await resume.click();
  await expect(resume).toBeHidden();
  await expect.poll(async () => (await calls()).length).toBeGreaterThan(before);
  await page.close();
  await expect.poll(quiet, { timeout: 30_000 }).toBe(true);
});

test('says so when the calls of the day are used up', async ({ page }) => {
  await page.goto('/?route=R100');
  await expect(summary(page)).toContainText('버스 3대');
  await fetch(`${FAKE}/exhaust`);
  await expect(page.locator('.status')).toContainText('오늘 조회 한도를 다 써서');
  await expect(summary(page)).toContainText('버스 3대');
});
