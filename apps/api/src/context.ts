import type { Logger } from 'pino';
import type { ServerEnv } from '@clipx/config';
import type { PrismaClient } from '@clipx/database';

/** Dependencies shared by all modules. Built once in server.ts; tests build their own. */
export interface AppContext {
  env: ServerEnv;
  db: PrismaClient;
  logger: Logger;
}
