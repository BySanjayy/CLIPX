import { describe, expect, it } from 'vitest';
import { retiredCategories, retiredLabel } from '../components/creator/retired-categories';
import { ApiError } from './api';
import { INVITATIONS_PATH, invitationCampaignHref, notificationLink } from './links';
import { SIGNUP_SLACK_MS, normaliseReferralCode, referralBelongsToAccount } from './referral-code';
import { claimErrorText, isDefinitiveClaimError } from './referral-errors';

const ID = '3f2b8c1e-5d4a-4b7e-9c2f-1a2b3c4d5e6f';

describe('R-1 invitation links', () => {
  it('links campaign_invitation notifications to the creator campaign page', () => {
    expect(
      notificationLink({ type: 'campaign_invitation', data: { campaignId: ID, invitationId: ID } }),
    ).toEqual({ href: `/creator/campaigns/${ID}`, label: 'View invitation' });
  });
  it('falls back to the invitations list when the campaign id is missing or not a UUID', () => {
    expect(invitationCampaignHref(undefined)).toBe(INVITATIONS_PATH);
    expect(invitationCampaignHref('../../admin')).toBe(INVITATIONS_PATH);
    expect(invitationCampaignHref(42)).toBe(INVITATIONS_PATH);
    expect(notificationLink({ type: 'campaign_invitation', data: {} })?.href).toBe(
      INVITATIONS_PATH,
    );
  });
  it('gives other notification types no link', () => {
    expect(notificationLink({ type: 'welcome', data: {} })).toBeNull();
    expect(
      notificationLink({ type: 'support_ticket_update', data: { campaignId: ID } }),
    ).toBeNull();
  });
});

describe('R-3 referral codes', () => {
  it('accepts 6-20 letters or digits and upper-cases them', () => {
    expect(normaliseReferralCode(' abc123 ')).toBe('ABC123');
    expect(normaliseReferralCode('ABCDEFGHIJKLMNOPQRST')).toBe('ABCDEFGHIJKLMNOPQRST');
  });
  it('rejects anything else', () => {
    for (const bad of [null, undefined, '', 'ABC12', 'A'.repeat(21), 'ABC-123', 'ABC 1234', '<x>'])
      expect(normaliseReferralCode(bad)).toBeNull();
  });
  it('auto-claims only a code saved before (or around) the account was created', () => {
    const created = '2026-11-28T10:00:00.000Z';
    const t = new Date(created).getTime();
    expect(referralBelongsToAccount({ code: 'ABC123', savedAt: t - 60_000 }, created)).toBe(true);
    expect(
      referralBelongsToAccount({ code: 'ABC123', savedAt: t + SIGNUP_SLACK_MS }, created),
    ).toBe(true);
    expect(
      referralBelongsToAccount({ code: 'ABC123', savedAt: t + SIGNUP_SLACK_MS + 1 }, created),
    ).toBe(false);
    expect(referralBelongsToAccount({ code: 'ABC123', savedAt: t }, 'not a date')).toBe(false);
  });
  it('forgets the code only on definitive refusals', () => {
    const err = (status: number, code = 'X') => new ApiError(status, code, 'msg');
    for (const s of [400, 404, 409]) expect(isDefinitiveClaimError(err(s))).toBe(true);
    for (const s of [401, 403, 429, 500, 503]) expect(isDefinitiveClaimError(err(s))).toBe(false);
    expect(isDefinitiveClaimError(new Error('offline'))).toBe(false);
  });
  it('shows the API message, with a clearer text for an unknown code', () => {
    expect(
      claimErrorText(new ApiError(409, 'CONFLICT', 'Your account already has a referral.')),
    ).toBe('Your account already has a referral.');
    expect(claimErrorText(new ApiError(404, 'NOT_FOUND', 'x'))).toMatch(/could not find/);
    expect(claimErrorText(new Error('offline'))).toMatch(/Try again later/);
  });
});

describe('R-5 retired categories', () => {
  const active = [{ slug: 'gaming' }, { slug: 'tech' }];
  it('lists stored categories that are not active, in stored order', () => {
    expect(retiredCategories(['tech', 'food-drink', 'gaming', 'old'], active)).toEqual([
      'food-drink',
      'old',
    ]);
    expect(retiredCategories([], active)).toEqual([]);
  });
  it('labels a slug readably', () => {
    expect(retiredLabel('food-drink')).toBe('Food drink');
  });
});
