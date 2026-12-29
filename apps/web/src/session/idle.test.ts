import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchIdle } from './idle.js';

class FakeDocument extends EventTarget {
  hidden = false;
  hide(hidden: boolean) {
    this.hidden = hidden;
    this.dispatchEvent(new Event('visibilitychange'));
  }
}

let page: FakeDocument;
let log: string[];
let watch: ReturnType<typeof watchIdle>;

beforeEach(() => {
  vi.useFakeTimers();
  page = new FakeDocument();
  log = [];
  watch = watchIdle(
    (why) => log.push(why),
    () => log.push('resume'),
    page,
  );
});
afterEach(() => {
  watch.stop();
  vi.useRealTimers();
});

it('pauses after 10 minutes without input', () => {
  vi.advanceTimersByTime(9 * 60_000);
  page.dispatchEvent(new Event('pointerdown'));
  vi.advanceTimersByTime(9 * 60_000);
  page.dispatchEvent(new Event('keydown'));
  vi.advanceTimersByTime(9 * 60_000);
  expect(log).toEqual([]);
  vi.advanceTimersByTime(60_000);
  expect(log).toEqual(['idle']);
  watch.resume();
  watch.resume();
  expect(log).toEqual(['idle', 'resume']);
  vi.advanceTimersByTime(10 * 60_000);
  expect(log).toEqual(['idle', 'resume', 'idle']);
});

it('pauses at once when hidden and resumes when shown', () => {
  page.hide(true);
  vi.advanceTimersByTime(20 * 60_000);
  page.hide(false);
  expect(log).toEqual(['hidden', 'resume']);
});

it('resumes an idle page that was hidden and comes back', () => {
  vi.advanceTimersByTime(10 * 60_000);
  page.hide(true);
  page.hide(false);
  expect(log).toEqual(['idle', 'resume']);
});

it('does nothing after stopping', () => {
  watch.stop();
  vi.advanceTimersByTime(20 * 60_000);
  page.hide(true);
  expect(log).toEqual([]);
});
