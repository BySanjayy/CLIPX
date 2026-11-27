import type {
  BuilderStep,
  CampaignStatus,
  CampaignVisibility,
  ContentType,
  Platform,
  RewardModel,
} from '@clipx/contracts';
import { formatInr, parsePaise, rupeesToPaise } from '@clipx/utilities/money';
import { formatIst } from '@clipx/utilities/time-format';

/**
 * Display and input helpers for the campaign screens. Amounts are paise strings from the
 * API, converted with BigInt only (never floating point). Dates are shown in IST and sent
 * as ISO strings with the +05:30 offset.
 */

export const STATUS_LABEL: Record<CampaignStatus, string> = {
  DRAFT: 'Draft',
  PENDING_REVIEW: 'In review',
  APPROVED: 'Approved',
  FUNDING_REQUIRED: 'Funding required',
  SCHEDULED: 'Scheduled',
  ACTIVE: 'Active',
  PAUSED: 'Paused',
  SUBMISSIONS_CLOSED: 'Submissions closed',
  SETTLING: 'Settling',
  COMPLETED: 'Completed',
  ARCHIVED: 'Archived',
  REJECTED: 'Not approved',
  CANCELLED: 'Cancelled',
  SUSPENDED: 'Suspended',
};

export const CONTENT_TYPE_LABEL: Record<ContentType, string> = {
  CLIPPING: 'Clipping',
  UGC: 'User-generated content (UGC)',
  LOGO_PLACEMENT: 'Logo placement',
  SOUND_PROMOTION: 'Sound promotion',
  SLIDESHOW: 'Slideshow',
  SPONSORED_ORIGINAL: 'Sponsored original video',
  CUSTOM: 'Custom format (needs approval)',
};

export const CONTENT_TYPE_HINT: Record<ContentType, string> = {
  CLIPPING: 'Creators cut short clips from your long-form source material.',
  UGC: 'Creators film their own content featuring your product.',
  LOGO_PLACEMENT: 'Your logo or watermark appears in the creator video.',
  SOUND_PROMOTION: 'Creators use your track or audio in their posts.',
  SLIDESHOW: 'Photo or image carousels built around your brief.',
  SPONSORED_ORIGINAL: 'An original video made for your brand.',
  CUSTOM: 'Describe the format; our review team checks it before launch.',
};

export const REWARD_MODEL_LABEL: Record<RewardModel, string> = {
  CPM: 'CPM (per 1,000 views)',
  FIXED_PER_POST: 'Fixed amount per approved post',
  RETAINER: 'Retainer',
  REWARD_POOL: 'Performance reward pool',
};

export const REWARD_MODEL_HINT: Record<RewardModel, string> = {
  CPM: 'Creators earn a rate for every 1,000 eligible views.',
  FIXED_PER_POST: 'Creators earn a set amount for each approved post.',
  RETAINER: 'Creators deliver a set number of posts per cycle for a cycle amount.',
  REWARD_POOL: 'Top performers share the reward budget, ranked by your rules.',
};

export const PLATFORM_LABEL: Record<Platform, string> = {
  YOUTUBE: 'YouTube',
  INSTAGRAM: 'Instagram',
  TIKTOK: 'TikTok',
  FACEBOOK: 'Facebook',
  X: 'X',
};

export const VISIBILITY_LABEL: Record<CampaignVisibility, string> = {
  PUBLIC: 'Public',
  APPLICATION_ONLY: 'Application only',
  PRIVATE: 'Private (invitation only)',
};

export const VISIBILITY_HINT: Record<CampaignVisibility, string> = {
  PUBLIC: 'Listed in Discover. Any eligible creator can join straight away.',
  APPLICATION_ONLY: 'Listed in Discover. Creators apply and your team reviews each application.',
  PRIVATE: 'Never listed. Only creators you invite can see and join it.',
};

export const STEP_LABEL: Record<BuilderStep, string> = {
  basics: 'Basic information',
  content_type: 'Content type',
  reward_model: 'Reward model',
  requirements: 'Requirements',
  budget: 'Budget',
  schedule: 'Schedule',
  visibility: 'Visibility',
  review: 'Review and submit',
};

export const ASSET_KIND_LABEL: Record<string, string> = {
  THUMBNAIL: 'Thumbnail',
  COVER: 'Cover image',
  SOURCE_MATERIAL: 'Source material',
  EXAMPLE_VIDEO: 'Example video',
  BRAND_KIT: 'Brand kit',
};

export const JOINED_VIA_LABEL: Record<string, string> = {
  OPEN_JOIN: 'Joined directly',
  APPLICATION: 'Accepted application',
  INVITATION: 'Invitation',
};

/** "SOME_VALUE", "some.value" or "someValue" → "Some value". */
export const human = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[._]/g, ' ')
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());

export const statusLabel = (s: string) => STATUS_LABEL[s as CampaignStatus] ?? human(s);

/** Paise string → "₹12,345.00", or null when absent or malformed. */
export function money(minor: string | null | undefined): string | null {
  if (minor == null) return null;
  try {
    return formatInr(parsePaise(minor));
  } catch {
    return null;
  }
}

/** Paise string → rupee input text ("1250" or "1250.50"). */
export function paiseToRupeesInput(minor: string | null | undefined): string {
  if (minor == null) return '';
  try {
    const p = parsePaise(minor);
    const whole = p / 100n;
    const frac = p % 100n;
    return frac === 0n ? whole.toString() : `${whole}.${frac.toString().padStart(2, '0')}`;
  } catch {
    return '';
  }
}

/** Rupee input text → paise string. Commas and spaces are ignored ("50,000" works). */
export function rupeesInputToPaise(
  text: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  const clean = text.replace(/[,\s₹]/g, '');
  if (clean === '') return { ok: true, value: null };
  try {
    const p = rupeesToPaise(clean);
    if (p <= 0n) return { ok: false, error: 'Enter an amount greater than ₹0' };
    return { ok: true, value: p.toString() };
  } catch {
    return { ok: false, error: 'Enter an amount in rupees, for example 50000 or 1250.50' };
  }
}

/** Whole-number input text → number. */
export function intInput(
  text: string,
  min: number,
  max: number,
): { ok: true; value: number | null } | { ok: false; error: string } {
  const clean = text.replace(/[,\s]/g, '');
  if (clean === '') return { ok: true, value: null };
  if (!/^\d+$/.test(clean)) return { ok: false, error: 'Enter a whole number' };
  const n = Number(clean);
  if (n < min) return { ok: false, error: `Enter ${min} or more` };
  if (n > max) return { ok: false, error: `Enter ${max.toLocaleString('en-IN')} or less` };
  return { ok: true, value: n };
}

const IST_OFFSET_MS = 330 * 60_000;

/** ISO (UTC) → value for <input type="datetime-local"> in IST ("2026-12-01T10:00"). */
export function isoToIstInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 16);
}

/** datetime-local value (read as IST) → ISO with offset ("2026-12-01T10:00:00+05:30"). */
export function istInputToIso(
  value: string,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === '') return { ok: true, value: null };
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::\d{2})?$/.exec(value);
  if (!m) return { ok: false, error: 'Enter a date and time' };
  return { ok: true, value: `${m[1]}:00+05:30` };
}

export const whenIst = (iso: string | null | undefined) =>
  iso ? `${formatIst(new Date(iso))} IST` : null;

/** Comma or new-line separated list → trimmed, de-duplicated items. */
export function splitList(text: string, sep: RegExp = /[,\n]/): string[] {
  return [
    ...new Set(
      text
        .split(sep)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(Math.round((bytes / (1024 * 1024)) * 10) / 10).toString()} MB`;
}
