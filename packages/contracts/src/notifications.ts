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

/**
 * Declared types that no Phase 2 code path emits (acceptance criterion 21). They stay in the
 * list so preferences keep a stable shape, but they are gated: GET reports them unavailable,
 * PATCH refuses them with FEATURE_DISABLED and notify() writes nothing for them.
 * Every other type has a producer (campaign_ending: close-submissions in the campaign service).
 */
export const GATED_NOTIFICATION_TYPES: Readonly<Partial<Record<NotificationType, string>>> = {
  campaign_recommendation:
    'Campaign recommendations need a recommendation engine, which is not built yet.',
};

export function isGatedNotificationType(type: string): boolean {
  return Object.prototype.hasOwnProperty.call(GATED_NOTIFICATION_TYPES, type);
}
