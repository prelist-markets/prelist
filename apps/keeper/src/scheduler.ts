import type { Logger } from "./ports";

export interface JobStatus {
  running: boolean;
  lastStartedAt: string | null;
  lastSucceededAt: string | null;
  lastError: string | null;
}

interface Job {
  name: string;
  /** Unix seconds now → the run key for this moment, or null if the job isn't due. */
  due(now: number): string | null;
  run(now: number): Promise<void>;
}

/**
 * Runs jobs on a one-second clock. Each job decides from the wall clock
 * whether it's due and returns a key for that slot, so a missed or slow tick
 * never runs a slot twice, and a job never overlaps itself.
 */
export class Scheduler {
  readonly status: Record<string, JobStatus> = {};
  private readonly jobs: Job[] = [];
  private readonly lastKey = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly log: Logger,
    private readonly clock: () => number = () => Date.now() / 1000,
  ) {}

  add(job: Job): this {
    this.jobs.push(job);
    this.status[job.name] = {
      running: false,
      lastStartedAt: null,
      lastSucceededAt: null,
      lastError: null,
    };
    return this;
  }

  start(): void {
    this.timer ??= setInterval(() => this.tick(), 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Public for tests: one pass over every job. */
  tick(): Promise<void>[] {
    const now = Math.floor(this.clock());
    const started: Promise<void>[] = [];
    for (const job of this.jobs) {
      const status = this.status[job.name] as JobStatus;
      const key = job.due(now);
      if (key === null || status.running || this.lastKey.get(job.name) === key) continue;
      this.lastKey.set(job.name, key);
      status.running = true;
      status.lastStartedAt = new Date(now * 1000).toISOString();
      started.push(
        job
          .run(now)
          .then(() => {
            status.lastSucceededAt = new Date().toISOString();
            status.lastError = null;
          })
          .catch((err: unknown) => {
            status.lastError = String(err);
            this.log.error("job failed", { job: job.name, error: String(err) });
          })
          .finally(() => {
            status.running = false;
          }),
      );
    }
    return started;
  }
}

/** Due during seconds [from, to] of every minute; keyed by the minute. */
export function everyMinute(from: number, to: number) {
  return (now: number): string | null => {
    const second = now % 60;
    return second >= from && second <= to ? String(Math.floor(now / 60)) : null;
  };
}

/** Due once per `minutes`-minute block, during seconds [from, to] of its first minute. */
export function everyMinutes(minutes: number, from: number, to: number) {
  return (now: number): string | null => {
    const minute = Math.floor(now / 60);
    const second = now % 60;
    return minute % minutes === 0 && second >= from && second <= to ? String(minute) : null;
  };
}

/**
 * Due in the last seconds before each minute ends, keyed by that minute end:
 * the moment Pyth samples are taken (market rules 4.3).
 */
export function beforeMinuteEnd(secondsBefore: number) {
  return (now: number): string | null => {
    const second = now % 60;
    return second >= 60 - secondsBefore ? String((Math.floor(now / 60) + 1) * 60) : null;
  };
}
