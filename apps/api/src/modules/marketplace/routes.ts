import { Router } from 'express';
import type { AppContext } from '../../context';

// Phase 2 workstream stub: routers are mounted in app.ts; implementation lands per workstream.

export function discoveryRoutes(_ctx: AppContext): Router {
  return Router();
}

export function applicationRoutes(_ctx: AppContext): Router {
  return Router();
}

export function creatorBookmarkRoutes(_ctx: AppContext): Router {
  return Router();
}

export function campaignInvitationRoutes(_ctx: AppContext): Router {
  return Router();
}

export function categoryRoutes(_ctx: AppContext): Router {
  return Router();
}

export function adminMarketplaceRoutes(_ctx: AppContext): Router {
  return Router();
}

export function sandboxConnectionRoutes(_ctx: AppContext): Router {
  return Router();
}
