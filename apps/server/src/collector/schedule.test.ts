import { beforeEach, describe, expect, it } from 'vitest';
import { type Job, nextJob, type ScheduleState, started } from './schedule.js';

const MINUTE = 60_000;

describe('nextJob', () => {
  let state: ScheduleState;
  let now: number;
  let log: { at: number; job: Job }[];

  beforeEach(() => {
    now = 100 * MINUTE;
    log = [];
    state = {
      routes: new Map(),
      stops: new Map(),
      inFlight: new Set(),
      watching: true,
      focus: [],
      stopIds: [],
      position: { sweepMs: 3 * MINUTE, focusMs: 5_000 },
      arrivalsMs: 30_000,
      blocked: false,
      sweptAt: null,
      focusedAt: null,
      arrivedAt: null,
    };
    for (let i = 0; i < 145; i++) state.routes.set(`run${i}`, { attemptedAt: null, buses: null });
    for (let i = 0; i < 24; i++) state.routes.set(`idle${i}`, { attemptedAt: null, buses: null });
  });

  const run = (ms: number, latencyMs = 600) => {
    const from = log.length;
    const running: { job: Job; until: number }[] = [];
    for (const end = now + ms; now < end; now += 100) {
      for (const call of running.filter((c) => c.until <= now)) {
        running.splice(running.indexOf(call), 1);
        state.inFlight.delete(call.job.id);
        const route = state.routes.get(call.job.id);
        if (route)
          route.buses = call.job.id.startsWith('idle') ? 0 : 200 - Number(call.job.id.slice(3));
      }
      for (let job = nextJob(state, now); job; job = nextJob(state, now)) {
        started(state, job, now);
        running.push({ job, until: now + latencyMs });
        log.push({ at: now, job });
        expect(state.inFlight.size).toBeLessThanOrEqual(3);
      }
    }
    for (const call of running) state.inFlight.delete(call.job.id);
    return log.slice(from);
  };
  const count = (jobs: { job: Job }[], id: string) =>
    jobs.filter(({ job }) => job.id === id).length;
  const busiestSecond = (jobs: { at: number }[]) => {
    const seconds = new Map<number, number>();
    for (const { at } of jobs) {
      const second = Math.floor(at / 1000);
      seconds.set(second, (seconds.get(second) ?? 0) + 1);
    }
    return Math.max(...seconds.values());
  };

  it('does nothing without viewers', () => {
    state.watching = false;
    expect(run(60 * MINUTE)).toEqual([]);
  });

  it('fills the map within a minute, then spreads the sweep evenly', () => {
    const first = run(45_000);
    expect(new Set(first.map(({ job }) => job.id)).size).toBe(169);
    run(5 * MINUTE);
    const steady = run(190_000);
    const times = [...Array(145).keys()].map((i) => count(steady, `run${i}`));
    expect(Math.min(...times)).toBeGreaterThanOrEqual(1);
    expect(steady.length).toBeGreaterThanOrEqual(143);
    expect(steady.length).toBeLessThanOrEqual(155);
    expect(busiestSecond(steady)).toBeLessThanOrEqual(2);
  });

  it('asks routes without buses only every 15 minutes', () => {
    const jobs = run(31 * MINUTE);
    expect(count(jobs, 'idle3')).toBe(3);
  });

  it('refills at once after a pause, busiest routes first', () => {
    run(MINUTE);
    now += 10 * MINUTE;
    const refill = run(40_000);
    expect(refill.slice(0, 3).map(({ job }) => job.id)).toEqual(['run0', 'run1', 'run2']);
    expect(refill.length).toBeGreaterThanOrEqual(145);
    expect(count(refill, 'idle3')).toBe(0);
  });

  it('fills the map in the morning when nothing ran at the last look', () => {
    run(MINUTE);
    for (const route of state.routes.values()) route.buses = 0;
    now += 8 * 60 * MINUTE;
    expect(new Set(run(45_000).map(({ job }) => job.id)).size).toBe(169);
  });

  it('asks many due routes without buses within one sweep while someone watches', () => {
    run(MINUTE);
    for (const route of state.routes.values()) {
      route.buses = 0;
      route.attemptedAt = now - 16 * MINUTE;
    }
    expect(new Set(run(4 * MINUTE).map(({ job }) => job.id)).size).toBe(169);
  });

  it('does not let one visitor speed up calls by changing the choice', () => {
    run(MINUTE);
    const calls = (choose: (i: number) => void) => {
      let made = 0;
      for (let i = 0; i < 300; i++) {
        choose(i);
        made += run(200, 100).filter(({ job }) => !job.sweep).length;
      }
      return made;
    };
    expect(calls((i) => (state.focus = [`run${i % 145}`]))).toBeLessThanOrEqual(61);
    state.focus = [];
    expect(calls((i) => (state.stopIds = [`s${i}`]))).toBeLessThanOrEqual(41);
    state.arrivalsMs = null;
    expect(calls((i) => (state.stopIds = [`t${i}`]))).toBeLessThanOrEqual(1);
  });

  it('asks a chosen route every 5 seconds, before the sweep', () => {
    state.focus = ['run144'];
    const jobs = run(60_000);
    expect(jobs[0]?.job.id).toBe('run144');
    expect(count(jobs, 'run144')).toBe(12);
  });

  it('slows down for a chosen route without buses', () => {
    state.focus = ['idle1'];
    expect(count(run(2 * MINUTE), 'idle1')).toBe(2);
  });

  it('shares the fast interval among more than five chosen routes', () => {
    state.focus = Array.from({ length: 10 }, (_, i) => `run${i}`);
    run(MINUTE);
    const jobs = run(MINUTE);
    for (const id of state.focus) expect(count(jobs, id)).toBe(6);
  });

  it('asks stops every 30 seconds and shares above twenty', () => {
    state.stopIds = ['a'];
    expect(count(run(MINUTE), 'a')).toBe(2);
    state.stopIds = Array.from({ length: 40 }, (_, i) => `s${i}`);
    const jobs = run(2 * MINUTE);
    for (const id of state.stopIds) expect(count(jobs, id)).toBe(2);
  });

  it('does not start a route that is still being asked', () => {
    state.focus = ['run1'];
    expect(count(run(30_000, 20_000), 'run1')).toBe(2);
  });

  it('keeps sweeping while routes fail', () => {
    const jobs: Job[] = [];
    for (let i = 0; i < 4 * 60; i++, now += 1000) {
      const job = nextJob(state, now);
      if (!job) continue;
      started(state, job, now);
      state.inFlight.clear();
      jobs.push(job);
    }
    expect(new Set(jobs.map((job) => job.id)).size).toBe(169);
    expect(jobs.length).toBeLessThan(260);
  });

  it.each(['exhausted', 'blocked'])('only probes every 15 minutes when %s', (why) => {
    run(MINUTE);
    if (why === 'exhausted') state.position = null;
    else state.blocked = true;
    state.stopIds = why === 'blocked' ? ['a'] : [];
    expect(run(14 * MINUTE)).toEqual([]);
    expect(run(31 * MINUTE)).toHaveLength(3);
    state.watching = false;
    expect(run(60 * MINUTE)).toEqual([]);
  });

  it('probes arrivals on their own budget', () => {
    state.arrivalsMs = null;
    state.stopIds = ['a'];
    expect(count(run(31 * MINUTE), 'a')).toBe(3);
  });
});
