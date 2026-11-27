/**
 * Notification types (MS §41) shared by API, worker and web. The last three are Phase 2
 * additions not named in MS §41 (D-031). Never carry private financial detail (BR-1405).
 */
export const NOTIFICATION_TYPES = [
  'welcome',
  'campaign_recommendation',
  'campaign_application_received',
  'application_accepted',
  'application_declined',
  'campaign_paused',
  'campaign_ending',
  'support_ticket_update',
  'campaign_review_decision',
  'campaign_invitation',
  'agency_client_invitation',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
