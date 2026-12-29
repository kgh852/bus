import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Limiter } from './limiter.js';

describe('Limiter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const settle = () => vi.advanceTimersByTimeAsync(0);

  it('runs at most three at a time', async () => {
    const limiter = new Limiter(0);
    const waiting: (() => void)[] = [];
    let running = 0;
    let most = 0;
    const jobs = Array.from({ length: 10 }, () =>
      limiter.run(async () => {
        most = Math.max(most, ++running);
        await new Promise<void>((done) => waiting.push(done));
        running--;
      }),
    );
    for (let i = 0; i < 10; i++) {
      await settle();
      waiting.shift()?.();
    }
    await Promise.all(jobs);
    expect(most).toBe(3);
  });

  it('frees the place of a job that fails', async () => {
    const limiter = new Limiter(0);
    for (let i = 0; i < 4; i++) {
      await expect(limiter.run(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    }
    await expect(limiter.run(async () => 'yes')).resolves.toBe('yes');
  });

  it('waits longer after each pause, up to a minute, and starts over after a success', async () => {
    const limiter = new Limiter(0);
    const waited = async () => {
      const started = Date.now();
      const job = limiter.run(async () => Date.now() - started);
      await vi.advanceTimersByTimeAsync(60_000);
      return job;
    };
    const waits: number[] = [];
    for (let i = 0; i < 6; i++) {
      limiter.pause();
      waits.push(await waited());
    }
    expect(waits).toEqual([5_000, 10_000, 20_000, 40_000, 60_000, 60_000]);
    limiter.succeeded();
    limiter.pause();
    expect(await waited()).toBe(5_000);
  });

  it('counts three throttled answers at once as one pause', async () => {
    const limiter = new Limiter(0);
    limiter.pause();
    limiter.pause();
    limiter.pause();
    const started = Date.now();
    const job = limiter.run(async () => Date.now() - started);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await job).toBe(5_000);
  });

  it('starts jobs at least 200 ms apart', async () => {
    const limiter = new Limiter();
    const starts: number[] = [];
    const jobs = Array.from({ length: 5 }, () =>
      limiter.run(async () => void starts.push(Date.now())),
    );
    await vi.advanceTimersByTimeAsync(2_000);
    await Promise.all(jobs);
    expect(starts.slice(1).map((at, i) => at - (starts[i] ?? 0))).toEqual([200, 200, 200, 200]);
  });
});
