import { pino } from 'pino';
import { loadServerEnv } from '@clipx/config';
import { createPrismaClient } from '@clipx/database';
import { createApp } from './app';

const env = loadServerEnv();
const logger = pino({ level: env.LOG_LEVEL, base: { service: 'api', env: env.APP_ENV } });
const db = createPrismaClient(env.DATABASE_URL);
const app = createApp({ env, db, logger });

const server = app.listen(env.API_PORT, env.API_HOST, () =>
  logger.info({ host: env.API_HOST, port: env.API_PORT }, 'api listening'),
);

const shutdown = (signal: string) => {
  logger.info({ signal }, 'shutting down');
  server.close(() => {
    void db.$disconnect().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
