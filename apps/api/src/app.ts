import express, { Router } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { corsOrigins, trustProxySetting } from '@clipx/config';
import type { AppContext } from './context';
import { send } from './lib/http';
import { authenticate } from './middleware/auth';
import { csrf, errorHandler, notFound, requestId } from './middleware/core';
import { authRoutes } from './modules/auth/routes';
import { meRoutes } from './modules/me/routes';
import { invitationRoutes, organizationRoutes } from './modules/organizations/routes';
import { fileRoutes } from './modules/files/routes';
import { adminCampaignRoutes, campaignRoutes } from './modules/campaigns/routes';
import {
  adminMarketplaceRoutes,
  applicationRoutes,
  campaignInvitationRoutes,
  categoryRoutes,
  creatorBookmarkRoutes,
  discoveryRoutes,
  sandboxConnectionRoutes,
} from './modules/marketplace/routes';
import {
  agencyRelationshipRoutes,
  agencyRoutes,
  creatorRoutes,
  organizationExtrasRoutes,
} from './modules/creators/routes';
import {
  adminSupportRoutes,
  leaderboardRoutes,
  notificationPreferenceRoutes,
  notificationRoutes,
  referralRoutes,
  supportRoutes,
} from './modules/engagement/routes';

/**
 * Remove one-time tokens from a logged URL: path segment after /invitations/ (org invites,
 * MS §34) or /campaign-invitations/ (private campaign links, MS §17), and ?token=.
 */
export function scrubTokens(url: string | undefined): string | undefined {
  return url
    ?.replace(/(\/(?:campaign-)?invitations\/)[^/?#]+/g, '$1[REDACTED]')
    .replace(/([?&]token=)[^&#]*/g, '$1[REDACTED]');
}

export function createApp(ctx: AppContext) {
  const app = express();
  app.disable('x-powered-by');
  // Forwarding headers are trusted only from explicitly configured proxies (D-019).
  // Unset TRUST_PROXY = trust none: req.ip is the socket address. Deployed environments
  // refuse to boot until TRUST_PROXY is set and the topology is verified (config gate).
  app.set('trust proxy', trustProxySetting(ctx.env));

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
          // Token-bearing pages (reset, verify, invite) leak their URL via Referer.
          'req.headers.referer',
          'req.query.token',
        ],
        censor: '[REDACTED]',
      },
      // Invitation tokens travel in the path (MS §34 POST /invitations/:token/accept).
      serializers: {
        req: (req: { url?: string }) => ({ ...req, url: scrubTokens(req.url) }),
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
  // ---- Phase 2 (mount order matters where routers share a prefix) ----
  v1.use('/files', fileRoutes(ctx));
  v1.use('/campaigns', discoveryRoutes(ctx)); // GET / (discovery), join/leave/membership, applications, invitations
  v1.use('/campaigns', campaignRoutes(ctx)); // builder, reads, lifecycle, assets, sandbox funding
  v1.use('/applications', applicationRoutes(ctx));
  v1.use('/campaign-invitations', campaignInvitationRoutes(ctx));
  v1.use('/campaign-categories', categoryRoutes(ctx));
  v1.use('/sandbox/platform-connections', sandboxConnectionRoutes(ctx));
  v1.use('/creators', creatorBookmarkRoutes(ctx)); // /me/bookmarks
  v1.use('/creators', creatorRoutes(ctx)); // /me, dashboard, onboarding, public profiles
  v1.use('/organizations', organizationExtrasRoutes(ctx)); // brands, dashboard, analytics, activity, lists
  v1.use('/agencies', agencyRoutes(ctx));
  v1.use('/agency-relationships', agencyRelationshipRoutes(ctx));
  v1.use('/notifications', notificationRoutes(ctx));
  v1.use('/notification-preferences', notificationPreferenceRoutes(ctx));
  v1.use('/support', supportRoutes(ctx));
  v1.use('/referrals', referralRoutes(ctx));
  v1.use('/leaderboard', leaderboardRoutes(ctx));
  v1.use('/admin/campaigns', adminCampaignRoutes(ctx));
  v1.use('/admin/support', adminSupportRoutes(ctx));
  v1.use('/admin', adminMarketplaceRoutes(ctx)); // featured placements, categories

  app.use('/api/v1', v1);
  app.use(notFound);
  app.use(errorHandler(ctx));
  return app;
}
