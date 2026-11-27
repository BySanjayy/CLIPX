import { Router } from 'express';
import type { AppContext } from '../../context';

// Phase 2 workstream stub: routers are mounted in app.ts; implementation lands per workstream.

export function creatorRoutes(_ctx: AppContext): Router {
  return Router();
}

export function organizationExtrasRoutes(_ctx: AppContext): Router {
  return Router();
}

export function agencyRoutes(_ctx: AppContext): Router {
  return Router();
}

export function agencyRelationshipRoutes(_ctx: AppContext): Router {
  return Router();
}
