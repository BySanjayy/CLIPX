/**
 * notify() lives in @clipx/database so the API and the worker share one delivery path
 * (preferences, gated types, dedupe across channels; R-8). Re-exported here with the same
 * signature for existing imports.
 */
export {
  notify,
  notifyCampaignMembers,
  submissionsClosedNotice,
  type CampaignNotice,
  type NotifyInput,
} from '@clipx/database';

/** Re-exported for existing imports; the list lives in @clipx/contracts (shared with web). */
export { NOTIFICATION_TYPES, type NotificationType } from '@clipx/contracts';
