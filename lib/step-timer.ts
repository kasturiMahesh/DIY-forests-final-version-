/** Milliseconds spent per step of one request, for a single log line such as "read 1, verify 0, process 42 ms". */
export class StepTimer {
  readonly startedAt: number;
  private last: number;
  private readonly steps: [string, number][] = [];

  constructor(startedAt: number = Date.now()) {
    this.startedAt = startedAt;
    this.last = startedAt;
  }

  /** Ends the current step: the time since the previous mark (or the start) is booked to `step`. */
  mark(step: string): void {
    const now = Date.now();
    this.steps.push([step, now - this.last]);
    this.last = now;
  }

  get totalMs(): number {
    return Date.now() - this.startedAt;
  }

  /** "read 1, verify 0, begin 3, ... ms", or "no step finished" (e.g. stuck reading the body). */
  summary(): string {
    if (!this.steps.length) return "no step finished";
    return `${this.steps.map(([s, ms]) => `${s} ${ms}`).join(", ")} ms`;
  }
}
