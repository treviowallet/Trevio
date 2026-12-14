import { performance } from "node:perf_hooks";

export type MonotonicClock = () => number;
export class RoundDeadline {
  private readonly end: number;
  constructor(
    budgetMs: number,
    private readonly clock: MonotonicClock = () => performance.now(),
  ) {
    this.end = clock() + budgetMs;
  }
  remaining() {
    return Math.max(0, this.end - this.clock());
  }
  // Leave time for persistence. No unawaited operation races a timeout.
  canStart() {
    return this.remaining() > 750;
  }
  async run<T>(work: (signal: AbortSignal) => Promise<T>, maximumMs = 10000): Promise<T> {
    const controller = new AbortController();
    const duration = Math.min(maximumMs, this.remaining() - 500);
    if (duration <= 0) controller.abort();
    const timer = setTimeout(() => controller.abort(), Math.max(1, duration));
    timer.unref();
    try {
      controller.signal.throwIfAborted();
      const result = await work(controller.signal);
      controller.signal.throwIfAborted();
      return result;
    } finally {
      clearTimeout(timer);
    }
  }
}
