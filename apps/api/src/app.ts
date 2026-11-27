import express, { Router } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { corsOrigins } from '@clipx/config';
import type { AppContext } from './context';
import { send } from './lib/http';
import { authenticate } from './middleware/auth';
import { csrf, errorHandler, notFound, requestId } from './middleware/core';
import { authRoutes } from './modules/auth/routes';
import { meRoutes } from './modules/me/routes';
import { invitationRoutes, organizationRoutes } from './modules/organizations/routes';

export function createApp(ctx: AppContext) {
  const app = express();
  app.disable('x-powered-by');
  // Behind exactly one proxy (Next.js rewrite locally, load balancer in prod) so req.ip is the client.
  app.set('trust proxy', 1);

  app.use(requestId);
  app.use(
    pinoHttp({
      logger: ctx.logger,
      genReqId: (req) => (req as express.Request).requestId,
      // MS §45: never log credentials or tokens.
      redact: {
        paths: [
          'req.headers.cookie',
          'req.headers.authorization',
          'req.headers["x-csrf-token"]',
          'res.headers["set-cookie"]',
        ],
        censor: '[REDACTED]',
      },
      autoLogging: { ignore: (req) => req.url?.startsWith('/api/v1/health') ?? false },
    }),
  );
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  const allow = corsOrigins(ctx.env);
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || allow.includes(origin)),
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  const v1 = Router();
  v1.get('/health/live', (req, res) => send(req, res, 200, { status: 'ok' }));
  v1.get('/health/ready', async (req, res) => {
    try {
      await ctx.db.$queryRaw`SELECT 1`;
      send(req, res, 200, { status: 'ok', checks: { database: 'ok' } });
    } catch {
      res.status(503).json({
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Database unavailable',
          details: { checks: { database: 'fail' } },
          requestId: req.requestId,
        },
      });
    }
  });
  v1.use(csrf(ctx));
  v1.use(authenticate(ctx));
  v1.use('/auth', authRoutes(ctx));
  v1.use('/me', meRoutes(ctx));
  v1.use('/organizations', organizationRoutes(ctx));
  v1.use('/invitations', invitationRoutes(ctx));

  app.use('/api/v1', v1);
  app.use(notFound);
  app.use(errorHandler(ctx));
  return app;
}
