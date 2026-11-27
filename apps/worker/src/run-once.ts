import { loadServerEnv } from '@clipx/config';
import { createPrismaClient } from '@clipx/database';
import {
  campaignExpirationJob,
  campaignInvitationExpiryJob,
  campaignSchedulingJob,
} from './campaign-jobs';
import type { JobHandler } from './jobs';
import { outboxRetentionJob } from './retention';

/**
 * Runs ONE named background job once and exits (local/test tooling, e.g. the e2e brand
 * journey). Same env validation and job code as the long-running worker (src/index.ts);
 * it never sends email and never loops.
 *
 *   node --env-file-if-exists=../../.env dist/run-once.js campaign-scheduling
 *
 * Prints `{"job":"<name>","processed":<n>}` on stdout. Exit code 2 = unknown job name.
 */
const env = loadServerEnv();
const jobs: JobHandler[] = [
  outboxRetentionJob,
  campaignSchedulingJob(env),
  campaignExpirationJob(),
  campaignInvitationExpiryJob(),
];

const name = process.argv[2];
const job = jobs.find((j) => j.name === name);
if (!job) {
  process.stderr.write(
    `Usage: run-once <job>\nKnown jobs: ${jobs.map((j) => j.name).join(', ')}\n`,
  );
  process.exit(2);
}

const db = createPrismaClient(env.DATABASE_URL);
try {
  const { processed } = await job.runOnce(db, new Date());
  process.stdout.write(`${JSON.stringify({ job: job.name, processed })}\n`);
} finally {
  await db.$disconnect();
}
