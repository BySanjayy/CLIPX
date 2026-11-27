import type {
  ApplicationStatus,
  CampaignCardDto,
  CampaignStatus,
  ContentType,
  JoinStatus,
  MembershipStatus,
  Platform,
  RewardModel,
} from '@clipx/contracts';
import type { BadgeTone, PayoutModel } from '@clipx/ui';
import { formatInr } from '@clipx/utilities/money';

/**
 * Display helpers for marketplace screens. Every value shown comes from the API; these
 * functions only format it (paise strings via BigInt, IST dates). Nothing is computed here
 * that the backend owns (rates, budgets, counts).
 */

export const PLATFORM_LABEL: Record<Platform, string> = {
  YOUTUBE: 'YouTube',
  INSTAGRAM: 'Instagram',
  TIKTOK: 'TikTok',
  FACEBOOK: 'Facebook',
  X: 'X',
};

export const CONTENT_TYPE_LABEL: Record<ContentType, string> = {
  CLIPPING: 'Clipping',
  UGC: 'User-generated content',
  LOGO_PLACEMENT: 'Logo placement',
  SOUND_PROMOTION: 'Sound promotion',
  SLIDESHOW: 'Slideshow',
  SPONSORED_ORIGINAL: 'Sponsored original',
  CUSTOM: 'Custom format',
};

export const REWARD_MODEL_LABEL: Record<RewardModel, string> = {
  CPM: 'Per 1,000 views',
  FIXED_PER_POST: 'Fixed per post',
  RETAINER: 'Retainer',
  REWARD_POOL: 'Reward pool',
};

/** Reward model -> payout badge swatch (colour always paired with text, WCAG 1.4.1). */
export const PAYOUT_MODEL: Record<RewardModel, PayoutModel> = {
  CPM: 'cpm',
  FIXED_PER_POST: 'per_post',
  RETAINER: 'retainer',
  REWARD_POOL: 'pool',
};

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  DRAFT: 'Draft',
  PENDING_REVIEW: 'In review',
  APPROVED: 'Approved',
  FUNDING_REQUIRED: 'Funding required',
  SCHEDULED: 'Scheduled',
  ACTIVE: 'Live',
  PAUSED: 'Paused',
  SUBMISSIONS_CLOSED: 'Submissions closed',
  SETTLING: 'Settling',
  COMPLETED: 'Completed',
  ARCHIVED: 'Archived',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
  SUSPENDED: 'Suspended',
};

export const VISIBILITY_LABEL = {
  PUBLIC: 'Open to join',
  APPLICATION_ONLY: 'Application required',
  PRIVATE: 'Invitation only',
} as const;

export const JOIN_STATUS_LABEL: Record<JoinStatus, { label: string; tone: BadgeTone }> = {
  joined: { label: 'Joined', tone: 'success' },
  application_pending: { label: 'Application pending', tone: 'info' },
  eligible_to_join: { label: 'Open to join', tone: 'success' },
  application_required: { label: 'Apply to join', tone: 'info' },
  invited: { label: 'You are invited', tone: 'info' },
  not_eligible: { label: 'Not eligible yet', tone: 'warning' },
  not_accepting: { label: 'Not accepting creators', tone: 'neutral' },
  sign_in_required: { label: 'Log in to join', tone: 'neutral' },
};

export const APPLICATION_STATUS_LABEL: Record<
  ApplicationStatus,
  { label: string; tone: BadgeTone }
> = {
  PENDING: { label: 'Pending review', tone: 'info' },
  ACCEPTED: { label: 'Accepted', tone: 'success' },
  DECLINED: { label: 'Declined', tone: 'danger' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
};

export const MEMBERSHIP_STATUS_LABEL: Record<MembershipStatus, { label: string; tone: BadgeTone }> =
  {
    ACTIVE: { label: 'Active member', tone: 'success' },
    LEFT: { label: 'Left', tone: 'neutral' },
    REMOVED: { label: 'Removed by the brand', tone: 'danger' },
  };

const PAISE = /^(0|[1-9][0-9]*)$/;

/** Paise decimal string -> "₹12,345" (or "₹12,345.50"). null for missing or malformed values. */
export function inr(paise: string | null | undefined): string | null {
  if (!paise || !PAISE.test(paise)) return null;
  return formatInr(BigInt(paise), { trimZeroPaise: true });
}

/** Human reward-rate line for a card or summary, from the API's rate fields only. */
export function rewardRateText(
  model: RewardModel | null,
  rate: Pick<
    CampaignCardDto['rewardRate'],
    'ratePerThousandViewsMinor' | 'amountPerPostMinor' | 'cycleAmountMinor'
  >,
): string | null {
  switch (model) {
    case 'CPM': {
      const v = inr(rate.ratePerThousandViewsMinor);
      return v ? `${v} per 1,000 eligible views` : null;
    }
    case 'FIXED_PER_POST': {
      const v = inr(rate.amountPerPostMinor);
      return v ? `${v} per approved post` : null;
    }
    case 'RETAINER': {
      const v = inr(rate.cycleAmountMinor);
      return v ? `${v} per cycle` : null;
    }
    case 'REWARD_POOL':
      return 'Shared between ranked winners';
    default:
      return null;
  }
}

const IST_DATE = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** ISO timestamp -> "27 Nov 2026" in IST. */
export function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : IST_DATE.format(d);
}

const DAY_MS = 86_400_000;

/** "today", "3 days ago", "2 months ago" (age of a record; never a countdown we cannot back). */
export function relativeAge(iso: string, now: Date = new Date()): string {
  const days = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / DAY_MS));
  const rtf = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' });
  if (days < 30) return rtf.format(-days, 'day');
  if (days < 365) return rtf.format(-Math.floor(days / 30), 'month');
  return rtf.format(-Math.floor(days / 365), 'year');
}

/** "YouTube, Instagram" */
export const platformList = (ps: readonly Platform[]) =>
  ps.length ? ps.map((p) => PLATFORM_LABEL[p] ?? p).join(', ') : null;

/** Seconds -> "45 s" / "2 min 30 s". */
export function duration(seconds: number | null | undefined): string | null {
  if (!seconds) return null;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (!m) return `${s} s`;
  return s ? `${m} min ${s} s` : `${m} min`;
}

/** Country code -> name ("IN" -> "India"); falls back to the code. */
export function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['en-IN'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}
