/** In-app targets for notifications and invitations (R-1, D-036). Pure: unit-tested. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const INVITATIONS_PATH = '/creator/invitations';

/** The creator campaign page, where "Accept invitation and join" lives; ids are checked first. */
export const invitationCampaignHref = (campaignId: unknown): string =>
  typeof campaignId === 'string' && UUID.test(campaignId)
    ? `/creator/campaigns/${campaignId}`
    : INVITATIONS_PATH;

/**
 * Where a notification leads, for types whose data carries a safe in-app target. Other types
 * carry no link (their data holds no path), so they render without one.
 */
export function notificationLink(n: {
  type: string;
  data: Record<string, unknown>;
}): { href: string; label: string } | null {
  if (n.type === 'campaign_invitation') {
    return { href: invitationCampaignHref(n.data.campaignId), label: 'View invitation' };
  }
  return null;
}
