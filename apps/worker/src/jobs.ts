import type { PrismaClient } from '@clipx/database';

/**
 * Background job contract (D-024). Phase 2 runs jobs by database polling inside the
 * worker; a queue (BullMQ) can later call the same `runOnce` without changing domain code.
 * Every job must be idempotent and safe to run concurrently on several workers
 * (claim rows with FOR UPDATE SKIP LOCKED or guarded UPDATE ... WHERE state = ...).
 */
export interface JobHandler {
  name: string;
  /** How often the poller runs it. */
  intervalMs: number;
  runOnce(db: PrismaClient, now: Date): Promise<{ processed: number }>;
}

/** Runs each job when due. Returns the per-job results of this tick (for logging/tests). */
export class PollingScheduler {
  private lastRun = new Map<string, number>();
  constructor(private readonly jobs: JobHandler[]) {}

  async tick(db: PrismaClient, now = new Date()): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const job of this.jobs) {
      const last = this.lastRun.get(job.name) ?? 0;
      if (now.getTime() - last < job.intervalMs) continue;
      this.lastRun.set(job.name, now.getTime());
      out[job.name] = (await job.runOnce(db, now)).processed;
    }
    return out;
  }
}
