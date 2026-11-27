import {
  ENABLED_PLATFORMS,
  campaignDraftPatchSchema,
  type CampaignDraftPatch,
  type CampaignVisibility,
  type ContentType,
  type Platform,
  type RewardModel,
} from '@clipx/contracts';
import {
  intInput,
  isoToIstInput,
  istInputToIso,
  paiseToRupeesInput,
  rupeesInputToPaise,
  splitList,
} from './format';
import type { CampaignDetail, RequirementsDto } from './types';

/**
 * Builder form model (MS §15, D-027). The form keeps what the user typed (rupees, IST
 * date-times, comma lists); `buildPatch` converts dirty fields to the API shape
 * (paise strings, ISO with offset, arrays) and validates them with the same contract
 * schema the API uses, so invalid input is held back instead of blocking the whole save.
 */

export type PatchKey = keyof CampaignDraftPatch;

export const REQ_INT = {
  minDurationSeconds: [1, 36_000],
  maxDurationSeconds: [1, 36_000],
  minFollowers: [0, 1_000_000_000],
  maxSubmissionsPerCreator: [1, 10_000],
} as const;
export const REQ_TEXT = {
  contentFormat: 200,
  disclosureRequirements: 1000,
  targetAudience: 500,
  accountEligibility: 500,
  submissionFrequency: 200,
  contentRights: 1000,
  prohibitedContent: 1000,
  sourceMaterialNote: 1000,
} as const;
export const REQ_LIST = [
  'requiredHashtags',
  'requiredMentions',
  'languages',
  'geoCountries',
] as const;

type ReqIntKey = keyof typeof REQ_INT;
type ReqTextKey = keyof typeof REQ_TEXT;
type ReqListKey = (typeof REQ_LIST)[number];
export type ReqKey = ReqIntKey | ReqTextKey | ReqListKey | 'exampleVideoUrls';

export interface RuleField {
  key: string;
  label: string;
  kind: 'money' | 'int' | 'text';
  required: boolean;
  min?: number;
  max?: number;
  hint?: string;
}

/** Model-specific settings (contracts REWARD_RULE_SCHEMAS). */
export const RULE_FIELDS: Record<RewardModel, RuleField[]> = {
  CPM: [
    {
      key: 'ratePerThousandViewsMinor',
      label: 'Rate per 1,000 views (₹)',
      kind: 'money',
      required: true,
    },
    {
      key: 'maximumPerSubmissionMinor',
      label: 'Maximum per submission (₹)',
      kind: 'money',
      required: false,
      hint: 'Optional. Caps what one post can earn.',
    },
    {
      key: 'perCreatorCapMinor',
      label: 'Per-creator cap (₹)',
      kind: 'money',
      required: false,
      hint: 'Optional. Caps what one creator can earn in this campaign.',
    },
    {
      key: 'minimumEligibleViews',
      label: 'Minimum eligible views',
      kind: 'int',
      required: false,
      min: 0,
      max: 100_000_000,
      hint: 'Optional. Posts below this view count earn nothing.',
    },
  ],
  FIXED_PER_POST: [
    {
      key: 'amountPerPostMinor',
      label: 'Amount per approved post (₹)',
      kind: 'money',
      required: true,
    },
    {
      key: 'maxPaidPostsPerCreator',
      label: 'Maximum paid posts per creator',
      kind: 'int',
      required: false,
      min: 1,
      max: 10_000,
      hint: 'Optional.',
    },
  ],
  RETAINER: [
    { key: 'cycleAmountMinor', label: 'Amount per cycle (₹)', kind: 'money', required: true },
    {
      key: 'deliverablesPerCycle',
      label: 'Deliverables per cycle',
      kind: 'int',
      required: true,
      min: 1,
      max: 1000,
    },
    {
      key: 'cycleLengthDays',
      label: 'Cycle length (days)',
      kind: 'int',
      required: true,
      min: 1,
      max: 365,
    },
  ],
  REWARD_POOL: [
    {
      key: 'winnerCount',
      label: 'Number of winners',
      kind: 'int',
      required: true,
      min: 1,
      max: 10_000,
    },
    {
      key: 'rankingBasis',
      label: 'How winners are ranked',
      kind: 'text',
      required: true,
      hint: 'For example: most eligible views during the campaign.',
    },
  ],
};

export interface FormState {
  title: string;
  brandId: string;
  categoryId: string;
  shortDescription: string;
  description: string;
  objective: string;
  thumbnailFileId: string | null;
  coverFileId: string | null;
  contentType: ContentType | '';
  customFormatNote: string;
  rewardModel: RewardModel | '';
  rewardRules: Record<string, string>;
  platforms: Platform[];
  requirements: Record<ReqKey, string>;
  budget: string;
  startsAt: string;
  endsAt: string;
  submissionDeadlineAt: string;
  reviewDeadlineAt: string;
  trackingPeriodDays: string;
  settlementIntervalDays: string;
  holdDurationDays: string;
  visibility: CampaignVisibility;
  applicationQuestions: string[];
  maxCreators: string;
}

const str = (v: unknown) => (v == null ? '' : String(v));

function rulesToForm(model: RewardModel | null, rules: Record<string, unknown> | null) {
  const out: Record<string, string> = {};
  if (!model || !rules) return out;
  for (const f of RULE_FIELDS[model]) {
    const v = rules[f.key];
    if (v == null) continue;
    out[f.key] = f.kind === 'money' ? paiseToRupeesInput(String(v)) : String(v);
  }
  return out;
}

function requirementsToForm(r: RequirementsDto | null): Record<ReqKey, string> {
  const out = {} as Record<ReqKey, string>;
  for (const k of Object.keys(REQ_INT) as ReqIntKey[]) out[k] = str(r?.[k]);
  for (const k of Object.keys(REQ_TEXT) as ReqTextKey[]) out[k] = str(r?.[k]);
  for (const k of REQ_LIST) out[k] = (r?.[k] ?? []).join(', ');
  out.exampleVideoUrls = (r?.exampleVideoUrls ?? []).join('\n');
  return out;
}

export function formFromDetail(c: CampaignDetail): FormState {
  return {
    title: c.title,
    brandId: c.brand?.id ?? '',
    categoryId: c.category?.id ?? '',
    shortDescription: str(c.shortDescription),
    description: str(c.description),
    objective: str(c.objective),
    thumbnailFileId: c.thumbnailFileId,
    coverFileId: c.coverFileId,
    contentType: c.contentType ?? '',
    customFormatNote: str(c.customFormatNote),
    rewardModel: c.rewardModel ?? '',
    rewardRules: rulesToForm(c.rewardModel, c.rewardRules),
    platforms: c.platforms.filter((p) => (ENABLED_PLATFORMS as readonly string[]).includes(p)),
    requirements: requirementsToForm(c.requirements),
    budget: paiseToRupeesInput(c.budget.requestedRewardBudgetMinor),
    startsAt: isoToIstInput(c.schedule.startsAt),
    endsAt: isoToIstInput(c.schedule.endsAt),
    submissionDeadlineAt: isoToIstInput(c.schedule.submissionDeadlineAt),
    reviewDeadlineAt: isoToIstInput(c.schedule.reviewDeadlineAt),
    trackingPeriodDays: str(c.schedule.trackingPeriodDays),
    settlementIntervalDays: str(c.schedule.settlementIntervalDays),
    holdDurationDays: str(c.schedule.holdDurationDays),
    visibility: c.visibility,
    applicationQuestions: c.applicationQuestions.length > 0 ? [...c.applicationQuestions] : [],
    maxCreators: str(c.maxCreators),
  };
}

type Conv = { ok: true; value: unknown } | { ok: false; errors: Record<string, string> };
const fail = (field: string, error: string): Conv => ({ ok: false, errors: { [field]: error } });
const okv = (value: unknown): Conv => ({ ok: true, value });
const textOrNull = (s: string) => (s.trim() === '' ? null : s.trim());

const SCHEDULE_DAYS = {
  trackingPeriodDays: [1, 365],
  settlementIntervalDays: [1, 90],
  holdDurationDays: [0, 180],
} as const;

function convertRules(f: FormState): Conv {
  if (!f.rewardModel) return okv(undefined);
  const out: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const field of RULE_FIELDS[f.rewardModel]) {
    const raw = f.rewardRules[field.key] ?? '';
    const path = `rewardRules.${field.key}`;
    if (field.kind === 'money') {
      const r = rupeesInputToPaise(raw);
      if (!r.ok) errors[path] = r.error;
      else if (r.value !== null) out[field.key] = r.value;
    } else if (field.kind === 'int') {
      const r = intInput(raw, field.min ?? 0, field.max ?? 1_000_000_000);
      if (!r.ok) errors[path] = r.error;
      else if (r.value !== null) out[field.key] = r.value;
    } else {
      const t = raw.trim();
      if (t.length > 0 && t.length < 3) errors[path] = 'Enter at least 3 characters';
      else if (t.length > 300) errors[path] = 'Use 300 characters or fewer';
      else if (t) out[field.key] = t;
    }
  }
  return Object.keys(errors).length > 0 ? { ok: false, errors } : okv(out);
}

function convertRequirements(f: FormState): Conv {
  const r = f.requirements;
  const out: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  for (const [k, [min, max]] of Object.entries(REQ_INT) as [
    ReqIntKey,
    readonly [number, number],
  ][]) {
    const v = intInput(r[k], min, max);
    if (!v.ok) errors[`requirements.${k}`] = v.error;
    else out[k] = v.value;
  }
  const minD = out.minDurationSeconds as number | null | undefined;
  const maxD = out.maxDurationSeconds as number | null | undefined;
  if (minD != null && maxD != null && maxD < minD) {
    errors['requirements.maxDurationSeconds'] =
      'Maximum duration must be at least the minimum duration';
  }
  for (const k of Object.keys(REQ_TEXT) as ReqTextKey[]) out[k] = textOrNull(r[k]);
  for (const k of REQ_LIST) {
    let items = splitList(r[k], /,/);
    if (k === 'geoCountries') items = items.map((s) => s.toUpperCase());
    if (k === 'requiredHashtags') items = items.map((s) => s.replace(/^#+/, '')).filter(Boolean);
    if (k === 'requiredMentions') items = items.map((s) => s.replace(/^@+/, '')).filter(Boolean);
    if (k === 'geoCountries' && items.some((s) => !/^[A-Z]{2}$/.test(s))) {
      errors[`requirements.${k}`] = 'Use two-letter country codes, for example IN';
    } else if (k === 'languages' && items.some((s) => s.length < 2 || s.length > 40)) {
      errors[`requirements.${k}`] = 'Each language needs 2 to 40 characters';
    } else if (items.some((s) => s.length > 60)) {
      errors[`requirements.${k}`] = 'Each item can have up to 60 characters';
    } else if (items.length > (k === 'geoCountries' ? 250 : k === 'languages' ? 20 : 30)) {
      errors[`requirements.${k}`] = 'Too many items';
    } else {
      out[k] = items;
    }
  }
  const urls = splitList(r.exampleVideoUrls, /\n/);
  const bad = urls.find((u) => {
    try {
      const p = new URL(u).protocol;
      return (p !== 'https:' && p !== 'http:') || u.length > 500;
    } catch {
      return true;
    }
  });
  if (bad) errors['requirements.exampleVideoUrls'] = `Not a valid web link: ${bad.slice(0, 60)}`;
  else if (urls.length > 10) errors['requirements.exampleVideoUrls'] = 'Add up to 10 links';
  else out.exampleVideoUrls = urls;
  return Object.keys(errors).length > 0 ? { ok: false, errors } : okv(out);
}

function convert(key: PatchKey, f: FormState): Conv {
  switch (key) {
    case 'title': {
      const t = f.title.trim();
      if (t.length < 3) return fail('title', 'Enter a title of at least 3 characters');
      return okv(t);
    }
    case 'brandId':
      return okv(f.brandId || null);
    case 'categoryId':
      return okv(f.categoryId || null);
    case 'shortDescription':
    case 'description':
    case 'objective':
    case 'customFormatNote':
      return okv(textOrNull(f[key]));
    case 'thumbnailFileId':
    case 'coverFileId':
      return okv(f[key]);
    case 'contentType':
      return okv(f.contentType || null);
    case 'rewardModel':
      return okv(f.rewardModel || null);
    case 'rewardRules':
      return convertRules(f);
    case 'platforms':
      return okv(f.platforms.filter((p) => (ENABLED_PLATFORMS as readonly string[]).includes(p)));
    case 'requirements':
      return convertRequirements(f);
    case 'requestedRewardBudgetMinor': {
      const r = rupeesInputToPaise(f.budget);
      return r.ok ? okv(r.value) : fail(key, r.error);
    }
    case 'startsAt':
    case 'endsAt':
    case 'submissionDeadlineAt':
    case 'reviewDeadlineAt': {
      const r = istInputToIso(f[key]);
      if (!r.ok) return fail(key, r.error);
      const start = f.startsAt;
      // Same cross-checks the API applies on save (start < end, start < submission deadline).
      if (key === 'startsAt' && start && f.endsAt && f.endsAt <= start) {
        return fail(key, 'The start must be before the end date');
      }
      if (
        key === 'startsAt' &&
        start &&
        f.submissionDeadlineAt &&
        f.submissionDeadlineAt <= start
      ) {
        return fail(key, 'The start must be before the submission deadline');
      }
      if (key === 'endsAt' && f.endsAt && start && f.endsAt <= start) {
        return fail(key, 'The end date must be after the start date');
      }
      if (key === 'submissionDeadlineAt' && f.submissionDeadlineAt && start) {
        if (f.submissionDeadlineAt <= start) {
          return fail(key, 'The submission deadline must be after the start date');
        }
      }
      return okv(r.value);
    }
    case 'trackingPeriodDays':
    case 'settlementIntervalDays':
    case 'holdDurationDays': {
      const [min, max] = SCHEDULE_DAYS[key];
      const r = intInput(f[key], min, max);
      return r.ok ? okv(r.value) : fail(key, r.error);
    }
    case 'maxCreators': {
      const r = intInput(f.maxCreators, 1, 1_000_000);
      return r.ok ? okv(r.value) : fail(key, r.error);
    }
    case 'visibility':
      return okv(f.visibility);
    case 'applicationQuestions': {
      const errors: Record<string, string> = {};
      const qs: string[] = [];
      f.applicationQuestions.forEach((q, i) => {
        const t = q.trim();
        if (!t) return;
        if (t.length < 3) errors[`applicationQuestions.${i}`] = 'Enter at least 3 characters';
        else qs.push(t);
      });
      if (Object.keys(errors).length > 0) return { ok: false, errors };
      return okv(qs.slice(0, 10));
    }
    default:
      return okv(undefined);
  }
}

/**
 * Build the PATCH body for the dirty keys. Keys whose input is invalid are left out and
 * reported in `errors` (keyed by API field path) so the rest still saves.
 */
export function buildPatch(
  f: FormState,
  keys: PatchKey[],
): { patch: Record<string, unknown>; sent: PatchKey[]; errors: Record<string, string> } {
  const patch: Record<string, unknown> = {};
  const sent: PatchKey[] = [];
  const errors: Record<string, string> = {};
  for (const key of keys) {
    const c = convert(key, f);
    if (!c.ok) {
      Object.assign(errors, c.errors);
      continue;
    }
    if (c.value === undefined) continue;
    // Final guard: the same contract schema the API applies.
    const check = campaignDraftPatchSchema.safeParse({ [key]: c.value });
    if (!check.success) {
      for (const issue of check.error.issues) {
        errors[issue.path.join('.') || key] ??= issue.message;
      }
      continue;
    }
    patch[key] = c.value;
    sent.push(key);
  }
  return { patch, sent, errors };
}

/** Top-level patch key an API field path belongs to ("rewardRules.x" → "rewardRules"). */
export const keyOfPath = (path: string) => path.split('.')[0] as PatchKey;
