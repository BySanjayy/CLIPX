'use client';

import type { BuilderStep, RewardModel } from '@clipx/contracts';
import { RULE_FIELDS } from './builder-form';
import {
  CONTENT_TYPE_LABEL,
  PLATFORM_LABEL,
  REWARD_MODEL_LABEL,
  STEP_LABEL,
  VISIBILITY_LABEL,
  money,
  whenIst,
} from './format';
import { BUDGET_RESTRICTED } from './shared';
import type { CampaignDetail } from './types';

type Row = [label: string, value: React.ReactNode];

const none = <span className="text-fg-muted">Not set</span>;
const text = (v: string | null | undefined) => (v && v.trim() ? v : none);
const list = (v: string[] | undefined, prefix = '') =>
  v && v.length > 0 ? v.map((x) => `${prefix}${x}`).join(', ') : none;
const num = (v: number | null | undefined, unit = '') =>
  v == null ? none : `${v.toLocaleString('en-IN')}${unit}`;

export function ruleRows(model: RewardModel | null, rules: Record<string, unknown> | null): Row[] {
  if (!model) return [];
  return RULE_FIELDS[model].map((f) => {
    const v = rules?.[f.key];
    if (v == null || v === '') return [f.label.replace(' (₹)', ''), none];
    if (f.kind === 'money') return [f.label.replace(' (₹)', ''), money(String(v)) ?? none];
    if (f.kind === 'int') return [f.label, Number(v).toLocaleString('en-IN')];
    return [f.label, String(v)];
  });
}

/** Sections of the campaign as saved on the server, one per builder step. */
export function summarySections(c: CampaignDetail): { step: BuilderStep; rows: Row[] }[] {
  const r = c.requirements;
  const s = c.schedule;
  return [
    {
      step: 'basics',
      rows: [
        ['Title', c.title],
        ['Brand', c.brand?.name ?? none],
        ['Category', c.category?.name ?? none],
        ['Short description', text(c.shortDescription)],
        [
          'Full description',
          c.description ? <span className="whitespace-pre-line">{c.description}</span> : none,
        ],
        ['Objective', text(c.objective)],
        ['Thumbnail', c.thumbnailFileId ? 'Attached' : none],
        ['Cover image', c.coverFileId ? 'Attached' : none],
      ],
    },
    {
      step: 'content_type',
      rows: [
        ['Content type', c.contentType ? CONTENT_TYPE_LABEL[c.contentType] : none],
        ...(c.contentType === 'CUSTOM'
          ? ([['Custom format', text(c.customFormatNote)]] as Row[])
          : []),
      ],
    },
    {
      step: 'reward_model',
      rows: [
        ['Reward model', c.rewardModel ? REWARD_MODEL_LABEL[c.rewardModel] : none],
        ...ruleRows(c.rewardModel, c.rewardRules),
      ],
    },
    {
      step: 'requirements',
      rows: [
        [
          'Platforms',
          c.platforms.length ? c.platforms.map((p) => PLATFORM_LABEL[p]).join(', ') : none,
        ],
        ['Minimum duration', num(r?.minDurationSeconds, ' s')],
        ['Maximum duration', num(r?.maxDurationSeconds, ' s')],
        ['Content format', text(r?.contentFormat)],
        ['Required hashtags', list(r?.requiredHashtags, '#')],
        ['Required mentions', list(r?.requiredMentions, '@')],
        ['Disclosure requirements', text(r?.disclosureRequirements)],
        ['Languages', list(r?.languages)],
        ['Target audience', text(r?.targetAudience)],
        ['Eligible countries', list(r?.geoCountries)],
        ['Account eligibility', text(r?.accountEligibility)],
        ['Minimum followers', num(r?.minFollowers)],
        ['Submission frequency', text(r?.submissionFrequency)],
        ['Maximum submissions per creator', num(r?.maxSubmissionsPerCreator)],
        ['Content rights', text(r?.contentRights)],
        ['Prohibited content', text(r?.prohibitedContent)],
        ['Source material', text(r?.sourceMaterialNote)],
        [
          'Example videos',
          r?.exampleVideoUrls.length ? (
            <ul className="flex flex-col gap-1">
              {r.exampleVideoUrls.map((u) => (
                <li key={u} className="break-all">
                  {u}
                </li>
              ))}
            </ul>
          ) : (
            none
          ),
        ],
      ],
    },
    {
      step: 'budget',
      rows: [
        [
          'Requested reward budget',
          // D-035: withheld (null) for roles without analytics:read; say so instead of "Not set".
          c.budget.restricted ? (
            <span className="text-fg-secondary">{BUDGET_RESTRICTED}</span>
          ) : (
            (money(c.budget.requestedRewardBudgetMinor) ?? none)
          ),
        ],
      ],
    },
    {
      step: 'schedule',
      rows: [
        ['Start', whenIst(s.startsAt) ?? none],
        ['End', whenIst(s.endsAt) ?? none],
        ['Submission deadline', whenIst(s.submissionDeadlineAt) ?? none],
        ['Review deadline', whenIst(s.reviewDeadlineAt) ?? none],
        ['Tracking period', num(s.trackingPeriodDays, ' days')],
        ['Settlement interval', num(s.settlementIntervalDays, ' days')],
        ['Hold duration', num(s.holdDurationDays, ' days')],
      ],
    },
    {
      step: 'visibility',
      rows: [
        ['Visibility', VISIBILITY_LABEL[c.visibility]],
        ['Maximum creators', num(c.maxCreators)],
        ...(c.visibility === 'APPLICATION_ONLY'
          ? ([
              [
                'Application questions',
                c.applicationQuestions.length ? (
                  <ol className="list-decimal pl-5">
                    {c.applicationQuestions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ol>
                ) : (
                  none
                ),
              ],
            ] as Row[])
          : []),
      ],
    },
  ];
}

export function CampaignSummary({
  campaign,
  onEdit,
  headingLevel = 3,
}: {
  campaign: CampaignDetail;
  onEdit?: (step: BuilderStep) => void;
  headingLevel?: 2 | 3;
}) {
  const H = headingLevel === 2 ? 'h2' : 'h3';
  return (
    <div className="flex flex-col gap-4">
      {summarySections(campaign).map((sec) => (
        <section
          key={sec.step}
          aria-labelledby={`summary-${sec.step}`}
          className="rounded-card border border-line bg-surface p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <H id={`summary-${sec.step}`} className="text-base font-semibold text-fg">
              {STEP_LABEL[sec.step]}
            </H>
            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(sec.step)}
                className="min-h-11 rounded-control px-3 text-sm font-semibold text-primary-ink underline-offset-4 hover:underline"
              >
                Edit<span className="sr-only"> {STEP_LABEL[sec.step]}</span>
              </button>
            )}
          </div>
          <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 text-sm md:grid-cols-[minmax(10rem,14rem)_1fr]">
            {sec.rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="font-medium text-fg-secondary">{label}</dt>
                <dd className="min-w-0 break-words text-fg">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
