const CONCURRENCY = 3;
const FIRST_PAUSE_MS = 5_000;
const LONGEST_PAUSE_MS = 60_000;

export class Limiter {
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  private pausedUntil = 0;
  private nextPauseMs = FIRST_PAUSE_MS;

  async run<T>(job: () => Promise<T>): Promise<T> {
    await this.takePlace();
    try {
      await this.waitForPause();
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

  private async waitForPause(): Promise<void> {
    for (let left = this.pausedUntil - Date.now(); left > 0; left = this.pausedUntil - Date.now()) {
      await new Promise((resolve) => setTimeout(resolve, left));
    }
  }
}
