const CONCURRENCY = 3;
const START_GAP_MS = 200;
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 60_000;

export class Limiter {
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  private pausedUntil = 0;
  private nextPauseMs = FIRST_PAUSE_MS;
  private nextStart = 0;

  constructor(private readonly startGapMs = START_GAP_MS) {}

  async run<T>(job: () => Promise<T>): Promise<T> {
    await this.takePlace();
    try {
      await this.waitForTurn();
      return await job();
    } finally {
      this.running--;
      this.waiting.shift()?.();
    }
  }

  pause(): void {
    const now = Date.now();
    if (now < this.pausedUntil) return;
    this.pausedUntil = now + this.nextPauseMs;
    this.nextPauseMs = Math.min(this.nextPauseMs * 2, LONGEST_PAUSE_MS);
  }

  succeeded(): void {
    this.nextPauseMs = FIRST_PAUSE_MS;
  }

  private async takePlace(): Promise<void> {
    while (this.running >= CONCURRENCY) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    this.running++;
  }

  private async waitForTurn(): Promise<void> {
    for (let now = Date.now(); ; now = Date.now()) {
      const start = Math.max(this.pausedUntil, this.nextStart);
      if (now >= start) {
        this.nextStart = now + this.startGapMs;
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, start - now));
    }
  }
}
