import type { Budget } from '../tago/tago.client.js';

export interface PositionIntervals {
  sweepMs: number;
  focusMs: number;
}

interface Step {
  above: number;
  sweep: number;
  focus: number;
}

const STEPS: readonly Step[] = [
  { above: 0.5, sweep: 1, focus: 1 },
  { above: 0.25, sweep: 5 / 3, focus: 2 },
  { above: 0.1, sweep: 10 / 3, focus: 6 },
];
const LAST_STEP = { sweep: 20 / 3, focus: 12 };
const RESERVE = 0.02;
const ARRIVALS_SLOW_BELOW = 0.25;
const ARRIVALS_MS = 30_000;

export function positionIntervals(
  budget: Budget | null,
  sweepMs: number,
  focusMs: number,
): PositionIntervals | null {
  const share = shareLeft(budget);
  if (share < RESERVE) return null;
  const step = STEPS.find(({ above }) => share > above) ?? LAST_STEP;
  return { sweepMs: Math.round(sweepMs * step.sweep), focusMs: focusMs * step.focus };
}

export function arrivalInterval(budget: Budget | null): number | null {
  const share = shareLeft(budget);
  if (share < RESERVE) return null;
  return share < ARRIVALS_SLOW_BELOW ? 2 * ARRIVALS_MS : ARRIVALS_MS;
}

function shareLeft(budget: Budget | null): number {
  return budget ? budget.remaining / budget.limit : 1;
}
