import { hostname } from 'node:os';
import { join } from 'node:path';
import { pino } from 'pino';
import { loadServerEnv } from '@clipx/config';
import { createPrismaClient } from '@clipx/database';
import {
  campaignExpirationJob,
  campaignInvitationExpiryJob,
  campaignSchedulingJob,
} from './campaign-jobs';
import { fileTransport, smtpTransport } from './email';
import { PollingScheduler } from './jobs';
import { relayOnce } from './relay';
import { outboxRetentionJob } from './retention';

/**
 * Phase 1 worker: transactional-outbox relay for emails. BullMQ queues for
 * tracking, rewards and payouts arrive in Phase 3/4 (docs/BACKGROUND_JOBS.md).
 */
const env = loadServerEnv();
const logger = pino({ level: env.LOG_LEVEL, base: { service: 'worker', env: env.APP_ENV } });
const db = createPrismaClient(env.DATABASE_URL);
const transport =
  env.EMAIL_TRANSPORT === 'smtp'
    ? smtpTransport(env.SMTP_URL!, env.EMAIL_FROM)
    : fileTransport(join(process.cwd(), '../../.local/mail'), (m) => logger.info(m));

const opts = {
  workerId: `${hostname()}:${process.pid}`,
  batchSize: 20,
  maxAttempts: 8,
  leaseMs: 5 * 60_000,
  webOrigin: env.WEB_ORIGIN,
};
let stopping = false;
// Database-polled jobs (D-024). Phase 2 domain jobs register here.
const scheduler = new PollingScheduler([
  outboxRetentionJob,
  // Failures a job survives (one campaign or application) are logged here and retried next run.
  campaignSchedulingJob(env, { log: logger }),
  campaignExpirationJob({ log: logger }),
  campaignInvitationExpiryJob(),
]);

async function loop() {
  logger.info({ transport: env.EMAIL_TRANSPORT }, 'worker started');
  while (!stopping) {
    try {
      const r = await relayOnce(db, transport, opts);
      const jobs = await scheduler.tick(db);
      if (Object.values(jobs).some((n) => n > 0)) logger.info(jobs, 'jobs ran');
      if (r.done || r.failed) logger.info(r, 'outbox relay pass');
    } catch (err) {
      logger.error({ err }, 'relay pass failed');
    }
    await new Promise((res) => setTimeout(res, 2000));
  }
  await db.$disconnect();
  process.exit(0);
}

process.on('SIGINT', () => (stopping = true));
process.on('SIGTERM', () => (stopping = true));
void loop();
