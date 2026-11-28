'use client';

import { useQuery } from '@tanstack/react-query';
import { forwardRef, useId, useState } from 'react';
import {
  CONTENT_TYPES,
  ENABLED_PLATFORMS,
  PLATFORMS,
  REWARD_MODELS,
  VISIBILITIES,
  type BuilderStep,
  type Platform,
  type RewardModel,
} from '@clipx/contracts';
import { Alert, Button, Field, Input, Select, Textarea, cn } from '@clipx/ui';
import { api } from '@/lib/api';
import { RULE_FIELDS, type FormState, type PatchKey, type ReqKey } from './builder-form';
import {
  CONTENT_TYPE_HINT,
  CONTENT_TYPE_LABEL,
  PLATFORM_LABEL,
  REWARD_MODEL_HINT,
  REWARD_MODEL_LABEL,
  STEP_LABEL,
  VISIBILITY_HINT,
  VISIBILITY_LABEL,
  money,
  whenIst,
} from './format';
import {
  ANALYTICS_PERMISSION,
  BUDGET_RESTRICTED,
  TAP,
  campaignCan,
  errText,
  isCode,
  uploadFile,
} from './shared';
import { ruleRows } from './summary';
import type {
  BrandOption,
  CampaignDetail,
  CategoryOption,
  FileDto,
  PricingEstimateDto,
  StepStatus,
} from './types';

export interface StepProps {
  form: FormState;
  campaign: CampaignDetail;
  update: (key: PatchKey, mutate: (f: FormState) => FormState) => void;
  errorFor: (path: string) => string | undefined;
  errors: Record<string, string>;
  readOnly: boolean;
  canBudget: boolean;
  status: StepStatus | undefined;
}

// ───────────── building blocks ─────────────

/** Step wrapper: fieldset + legend (the step heading receives focus on step change). */
export const StepFieldset = forwardRef<
  HTMLHeadingElement,
  { step: BuilderStep; index: number; readOnly: boolean; intro?: string; children: React.ReactNode }
>(function StepFieldset({ step, index, readOnly, intro, children }, ref) {
  return (
    <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-5">
      <legend className="mb-1">
        <h2 ref={ref} tabIndex={-1} className="text-xl font-semibold text-fg">
          <span className="text-fg-secondary">Step {index + 1} of 8: </span>
          {STEP_LABEL[step]}
        </h2>
      </legend>
      {intro && <p className="-mt-2 text-sm text-fg-secondary">{intro}</p>}
      {children}
    </fieldset>
  );
});

export function StillNeeded({ status }: { status: StepStatus | undefined }) {
  if (!status || status.complete || status.errors.length === 0) return null;
  return (
    <div className="rounded-control border border-line bg-surface-muted px-4 py-3 text-sm">
      <p className="font-medium text-fg">Still needed for this step</p>
      <ul className="mt-1 list-disc pl-5 text-fg-secondary">
        {status.errors.map((e, i) => (
          <li key={`${e.field}-${i}`}>{e.message}</li>
        ))}
      </ul>
    </div>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-line pt-4">
      <h3 className="text-base font-semibold text-fg">{title}</h3>
      {children}
    </section>
  );
}

function TextField({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  max,
  multiline,
  inputMode,
  type = 'text',
  readOnly,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
  max?: number;
  multiline?: boolean;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  type?: string;
  readOnly?: boolean;
}) {
  return (
    <Field id={id} label={label} error={error} hint={hint}>
      {(p) =>
        multiline ? (
          <Textarea
            {...p}
            value={value}
            maxLength={max}
            readOnly={readOnly}
            onChange={(e) => onChange(e.target.value)}
          />
        ) : (
          <Input
            {...p}
            type={type}
            className={TAP}
            value={value}
            maxLength={max}
            inputMode={inputMode}
            readOnly={readOnly}
            onChange={(e) => onChange(e.target.value)}
          />
        )
      }
    </Field>
  );
}

function RadioCards<T extends string>({
  name,
  legend,
  options,
  value,
  onChange,
  error,
  hint,
}: {
  name: string;
  legend: string;
  options: { value: T; label: string; hint?: string; disabled?: boolean }[];
  value: T | '';
  onChange: (v: T) => void;
  error?: string;
  hint?: string;
}) {
  const errId = `${name}-error`;
  const hintId = `${name}-hint`;
  return (
    <fieldset
      className="flex min-w-0 flex-col gap-2"
      aria-describedby={
        [hint ? hintId : '', error ? errId : ''].filter(Boolean).join(' ') || undefined
      }
    >
      <legend className="mb-1 text-sm font-medium text-fg">{legend}</legend>
      {hint && (
        <p id={hintId} className="-mt-1 text-xs text-fg-muted">
          {hint}
        </p>
      )}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {options.map((o) => {
          const id = `${name}-${o.value}`;
          const checked = value === o.value;
          return (
            <label
              key={o.value}
              htmlFor={id}
              className={cn(
                'flex min-h-11 cursor-pointer items-start gap-3 rounded-control border bg-surface p-3 text-sm',
                checked ? 'border-primary ring-1 ring-primary' : 'border-line-control',
                o.disabled && 'cursor-not-allowed opacity-60',
              )}
            >
              <input
                id={id}
                type="radio"
                name={name}
                value={o.value}
                checked={checked}
                disabled={o.disabled}
                onChange={() => onChange(o.value)}
                aria-labelledby={`${id}-label`}
                aria-describedby={o.hint ? `${id}-hint` : undefined}
                className="mt-0.5 size-4 shrink-0 accent-primary"
              />
              <span className="min-w-0">
                <span id={`${id}-label`} className="block font-medium text-fg">
                  {o.label}
                </span>
                {o.hint && (
                  <span id={`${id}-hint`} className="mt-0.5 block text-xs text-fg-secondary">
                    {o.hint}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      {error && (
        <p id={errId} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

// ───────────── Step 1: basic information ─────────────

function ImageUpload({
  id,
  label,
  fileId,
  organizationId,
  disabled,
  onChange,
  error,
}: {
  id: string;
  label: string;
  fileId: string | null;
  organizationId: string;
  disabled: boolean;
  onChange: (fileId: string | null) => void;
  error?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'info' | 'danger'; text: string } | null>(null);
  const [pending, setPending] = useState<FileDto | null>(null);
  const meta = useQuery({
    queryKey: ['file', fileId],
    enabled: !!fileId,
    queryFn: () => api<FileDto>(`/files/${fileId}`),
  });

  const accept = (f: FileDto) => {
    if (f.scanStatus === 'clean') {
      setPending(null);
      setMessage(null);
      onChange(f.id);
    } else if (f.scanStatus === 'rejected') {
      setPending(null);
      setMessage({
        tone: 'danger',
        text: 'The malware scan rejected this file. Try another image.',
      });
    } else {
      setPending(f);
      setMessage({
        tone: 'info',
        text: 'Uploaded. It is waiting for a malware scan and is attached once the scan passes.',
      });
    }
  };

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      accept(await uploadFile(file, 'campaign_asset', organizationId));
    } catch (err) {
      setMessage({
        tone: 'danger',
        text: isCode(err, 'FEATURE_DISABLED')
          ? 'File uploads are turned off in this environment.'
          : errText(err, 'Upload failed. Please try again.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const recheck = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      accept(await api<FileDto>(`/files/${pending.id}`));
    } catch (err) {
      setMessage({ tone: 'danger', text: errText(err) });
    } finally {
      setBusy(false);
    }
  };

  const hintId = `${id}-hint`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-fg">
        {label}
      </label>
      <p id={hintId} className="text-xs text-fg-muted">
        {fileId
          ? `Attached: ${meta.data?.name ?? 'image'}`
          : 'Optional. PNG, JPEG or WebP, up to 10 MB.'}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={id}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={disabled || busy}
          aria-describedby={[hintId, error ? `${id}-error` : ''].filter(Boolean).join(' ')}
          onChange={pick}
          className="min-h-11 max-w-full text-sm text-fg file:mr-3 file:min-h-11 file:rounded-control file:border file:border-line-control file:bg-surface file:px-3 file:text-sm file:font-semibold file:text-fg"
        />
        {fileId && !disabled && (
          <Button type="button" variant="ghost" className={TAP} onClick={() => onChange(null)}>
            Remove<span className="sr-only"> {label.toLowerCase()}</span>
          </Button>
        )}
        {pending && (
          <Button
            type="button"
            variant="secondary"
            className={TAP}
            loading={busy}
            onClick={recheck}
          >
            Check scan again
          </Button>
        )}
      </div>
      {busy && (
        <p className="text-xs text-fg-secondary" role="status">
          Uploading…
        </p>
      )}
      {message && (
        <p
          role={message.tone === 'danger' ? 'alert' : 'status'}
          className={cn(
            'text-xs',
            message.tone === 'danger' ? 'font-medium text-danger' : 'text-fg-secondary',
          )}
        >
          {message.text}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export function BasicsStep(p: StepProps & { headingRef: React.Ref<HTMLHeadingElement> }) {
  const { form, update, errorFor, campaign, readOnly } = p;
  const brands = useQuery({
    queryKey: ['org-brands', campaign.organizationId],
    queryFn: () => api<BrandOption[]>(`/organizations/${campaign.organizationId}/brands`),
    retry: false,
  });
  const categories = useQuery({
    queryKey: ['campaign-categories'],
    queryFn: () => api<CategoryOption[]>('/campaign-categories'),
  });
  const set =
    <K extends 'title' | 'shortDescription' | 'description' | 'objective'>(k: K) =>
    (v: string) =>
      update(k, (f) => ({ ...f, [k]: v }));
  const activeBrands = (brands.data ?? []).filter((b) => !b.archived || b.id === form.brandId);
  return (
    <StepFieldset ref={p.headingRef} step="basics" index={0} readOnly={readOnly}>
      <StillNeeded status={p.status} />
      <TextField
        id="f-title"
        label="Campaign title"
        value={form.title}
        onChange={set('title')}
        error={errorFor('title')}
        max={120}
      />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Field
          id="f-brand"
          label="Brand"
          error={errorFor('brandId')}
          hint={
            brands.error
              ? 'Brands could not be loaded for your role.'
              : activeBrands.length === 0 && !brands.isLoading
                ? 'Optional. Add brands under Organizations.'
                : 'Optional. Which of your brands this campaign is for.'
          }
        >
          {(fp) => (
            <Select
              {...fp}
              className={TAP}
              value={form.brandId}
              onChange={(e) => update('brandId', (f) => ({ ...f, brandId: e.target.value }))}
            >
              <option value="">No specific brand</option>
              {activeBrands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          id="f-category"
          label="Category"
          error={errorFor('categoryId')}
          hint={
            categories.error
              ? 'Categories could not be loaded.'
              : 'Optional. Helps creators find it.'
          }
        >
          {(fp) => (
            <Select
              {...fp}
              className={TAP}
              value={form.categoryId}
              onChange={(e) => update('categoryId', (f) => ({ ...f, categoryId: e.target.value }))}
            >
              <option value="">No category</option>
              {(categories.data ?? [])
                .filter((c) => c.isActive || c.id === form.categoryId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      </div>
      <TextField
        id="f-short"
        label="Short description"
        hint="One or two sentences shown on campaign cards (up to 280 characters)."
        value={form.shortDescription}
        onChange={set('shortDescription')}
        error={errorFor('shortDescription')}
        max={280}
      />
      <TextField
        id="f-description"
        label="Full description"
        hint="The brief creators read before joining."
        value={form.description}
        onChange={set('description')}
        error={errorFor('description')}
        max={20_000}
        multiline
      />
      <TextField
        id="f-objective"
        label="Campaign objective"
        hint="Optional. For example: awareness for a product launch."
        value={form.objective}
        onChange={set('objective')}
        error={errorFor('objective')}
        max={500}
      />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <ImageUpload
          id="f-thumbnail"
          label="Thumbnail image"
          fileId={form.thumbnailFileId}
          organizationId={campaign.organizationId}
          disabled={readOnly}
          error={errorFor('thumbnailFileId')}
          onChange={(id) => update('thumbnailFileId', (f) => ({ ...f, thumbnailFileId: id }))}
        />
        <ImageUpload
          id="f-cover"
          label="Cover image"
          fileId={form.coverFileId}
          organizationId={campaign.organizationId}
          disabled={readOnly}
          error={errorFor('coverFileId')}
          onChange={(id) => update('coverFileId', (f) => ({ ...f, coverFileId: id }))}
        />
      </div>
    </StepFieldset>
  );
}

// ───────────── Step 2: content type ─────────────

export function ContentTypeStep(p: StepProps & { headingRef: React.Ref<HTMLHeadingElement> }) {
  const { form, update, errorFor } = p;
  return (
    <StepFieldset ref={p.headingRef} step="content_type" index={1} readOnly={p.readOnly}>
      <StillNeeded status={p.status} />
      <RadioCards
        name="contentType"
        legend="Content type"
        value={form.contentType}
        error={errorFor('contentType')}
        onChange={(v) => update('contentType', (f) => ({ ...f, contentType: v }))}
        options={CONTENT_TYPES.map((t) => ({
          value: t,
          label: CONTENT_TYPE_LABEL[t],
          hint: CONTENT_TYPE_HINT[t],
        }))}
      />
      {form.contentType === 'CUSTOM' && (
        <TextField
          id="f-custom-format"
          label="Describe the custom format"
          hint="Up to 300 characters. Reviewers check custom formats before approval."
          value={form.customFormatNote}
          onChange={(v) => update('customFormatNote', (f) => ({ ...f, customFormatNote: v }))}
          error={errorFor('customFormatNote')}
          max={300}
          multiline
        />
      )}
    </StepFieldset>
  );
}

// ───────────── Step 3: reward model ─────────────

export function RewardModelStep(
  p: StepProps & {
    headingRef: React.Ref<HTMLHeadingElement>;
    switchModel: (m: RewardModel) => void;
    clearedFrom: RewardModel | null;
  },
) {
  const { form, update, errorFor, errors } = p;
  const model = form.rewardModel || null;
  const known = new Set(model ? RULE_FIELDS[model].map((f) => `rewardRules.${f.key}`) : []);
  const foreign = Object.entries(errors).filter(
    ([k]) => k.startsWith('rewardRules.') && !known.has(k),
  );
  return (
    <StepFieldset
      ref={p.headingRef}
      step="reward_model"
      index={2}
      readOnly={p.readOnly}
      intro="A campaign uses exactly one reward model. Switching models clears the settings of the previous model."
    >
      <StillNeeded status={p.status} />
      <RadioCards
        name="rewardModel"
        legend="Reward model"
        value={form.rewardModel}
        error={errorFor('rewardModel')}
        onChange={p.switchModel}
        options={REWARD_MODELS.map((m) => ({
          value: m,
          label: REWARD_MODEL_LABEL[m],
          hint: REWARD_MODEL_HINT[m],
        }))}
      />
      {p.clearedFrom && (
        <p role="status" className="text-sm text-fg-secondary">
          The {REWARD_MODEL_LABEL[p.clearedFrom]} settings were cleared.
        </p>
      )}
      {foreign.length > 0 && (
        <Alert tone="danger">
          <p className="font-medium">
            These settings do not belong to the selected reward model and were not saved:
          </p>
          <ul className="mt-1 list-disc pl-5">
            {foreign.map(([k, v]) => (
              <li key={k}>
                {k.replace('rewardRules.', '')}: {v}
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {model && (
        <fieldset className="flex min-w-0 flex-col gap-4 rounded-card border border-line p-4">
          <legend className="px-1 text-base font-semibold text-fg">
            {REWARD_MODEL_LABEL[model]} settings
          </legend>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {RULE_FIELDS[model].map((rf) => (
              <TextField
                key={`${model}-${rf.key}`}
                id={`f-rule-${rf.key}`}
                label={rf.label}
                hint={
                  rf.hint ??
                  (rf.kind === 'money'
                    ? 'Required. Amount in rupees, for example 250.'
                    : 'Required.')
                }
                value={form.rewardRules[rf.key] ?? ''}
                inputMode={
                  rf.kind === 'money' ? 'decimal' : rf.kind === 'int' ? 'numeric' : undefined
                }
                max={rf.kind === 'text' ? 300 : 20}
                multiline={rf.kind === 'text'}
                error={errorFor(`rewardRules.${rf.key}`)}
                onChange={(v) =>
                  update('rewardRules', (f) => ({
                    ...f,
                    rewardRules: { ...f.rewardRules, [rf.key]: v },
                  }))
                }
              />
            ))}
          </div>
        </fieldset>
      )}
    </StepFieldset>
  );
}

// ───────────── Step 4: requirements ─────────────

const REQ_FIELDS: {
  group: string;
  fields: {
    key: ReqKey;
    label: string;
    hint?: string;
    max?: number;
    numeric?: boolean;
    multiline?: boolean;
  }[];
}[] = [
  {
    group: 'Video',
    fields: [
      { key: 'minDurationSeconds', label: 'Minimum video duration (seconds)', numeric: true },
      { key: 'maxDurationSeconds', label: 'Maximum video duration (seconds)', numeric: true },
      {
        key: 'contentFormat',
        label: 'Content format',
        hint: 'For example: vertical 9:16 short video.',
        max: 200,
      },
    ],
  },
  {
    group: 'Captions and disclosure',
    fields: [
      {
        key: 'requiredHashtags',
        label: 'Required hashtags',
        hint: 'Separate with commas, for example: masalabox, ad',
      },
      {
        key: 'requiredMentions',
        label: 'Required mentions',
        hint: 'Account names, separated with commas.',
      },
      {
        key: 'disclosureRequirements',
        label: 'Disclosure requirements',
        hint: 'How creators must label paid partnerships (for example #ad, platform paid-partnership tag).',
        max: 1000,
        multiline: true,
      },
    ],
  },
  {
    group: 'Audience and eligibility',
    fields: [
      {
        key: 'languages',
        label: 'Languages',
        hint: 'Separate with commas, for example: Hindi, Tamil',
      },
      { key: 'targetAudience', label: 'Target audience', max: 500, multiline: true },
      {
        key: 'geoCountries',
        label: 'Eligible countries',
        hint: 'Two-letter country codes separated with commas, for example: IN',
      },
      {
        key: 'accountEligibility',
        label: 'Account eligibility',
        hint: 'Optional. For example: personal creator accounts only.',
        max: 500,
      },
      {
        key: 'minFollowers',
        label: 'Minimum followers',
        hint: 'Optional. Follower data arrives with social account connections, so this is checked from then on.',
        numeric: true,
      },
    ],
  },
  {
    group: 'Submissions',
    fields: [
      {
        key: 'submissionFrequency',
        label: 'Submission frequency',
        hint: 'For example: up to 3 posts a week.',
        max: 200,
      },
      { key: 'maxSubmissionsPerCreator', label: 'Maximum submissions per creator', numeric: true },
    ],
  },
  {
    group: 'Rights and source material',
    fields: [
      {
        key: 'contentRights',
        label: 'Content rights',
        hint: 'What the brand may do with creator posts.',
        max: 1000,
        multiline: true,
      },
      { key: 'prohibitedContent', label: 'Prohibited content', max: 1000, multiline: true },
      {
        key: 'sourceMaterialNote',
        label: 'Source material',
        hint: 'Where creators find the material to use. Upload files from the campaign page.',
        max: 1000,
        multiline: true,
      },
      {
        key: 'exampleVideoUrls',
        label: 'Example video links',
        hint: 'One link per line, up to 10.',
        multiline: true,
      },
    ],
  },
];

export function RequirementsStep(p: StepProps & { headingRef: React.Ref<HTMLHeadingElement> }) {
  const { form, update, errorFor } = p;
  const legendId = useId();
  const toggle = (pl: Platform, on: boolean) =>
    update('platforms', (f) => ({
      ...f,
      platforms: on ? [...new Set([...f.platforms, pl])] : f.platforms.filter((x) => x !== pl),
    }));
  const platformError = errorFor('platforms');
  return (
    <StepFieldset ref={p.headingRef} step="requirements" index={3} readOnly={p.readOnly}>
      <StillNeeded status={p.status} />
      <fieldset
        className="flex min-w-0 flex-col gap-1"
        aria-describedby={platformError ? 'f-platforms-error' : undefined}
      >
        <legend id={legendId} className="mb-1 text-sm font-medium text-fg">
          Platforms
        </legend>
        <p className="text-xs text-fg-muted">YouTube and Instagram are available for India.</p>
        <div className="grid grid-cols-1 gap-x-4 min-[480px]:grid-cols-2">
          {PLATFORMS.map((pl) => {
            const enabled = (ENABLED_PLATFORMS as readonly string[]).includes(pl);
            return (
              <label
                key={pl}
                className={cn(
                  'flex min-h-11 items-center gap-2 text-sm text-fg',
                  !enabled && 'cursor-not-allowed text-fg-muted',
                )}
              >
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={form.platforms.includes(pl)}
                  disabled={!enabled}
                  onChange={(e) => toggle(pl, e.target.checked)}
                />
                <span>
                  {PLATFORM_LABEL[pl]}
                  {!enabled && <span className="text-xs"> (not available in India yet)</span>}
                </span>
              </label>
            );
          })}
        </div>
        {platformError && (
          <p id="f-platforms-error" role="alert" className="text-xs font-medium text-danger">
            {platformError}
          </p>
        )}
      </fieldset>
      {REQ_FIELDS.map((g) => (
        <Group key={g.group} title={g.group}>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            {g.fields.map((rf) => (
              <div key={rf.key} className={rf.multiline ? 'md:col-span-2' : undefined}>
                <TextField
                  id={`f-req-${rf.key}`}
                  label={rf.label}
                  hint={rf.hint ?? 'Optional.'}
                  value={form.requirements[rf.key]}
                  max={rf.max}
                  inputMode={rf.numeric ? 'numeric' : undefined}
                  multiline={rf.multiline}
                  error={errorFor(`requirements.${rf.key}`)}
                  onChange={(v) =>
                    update('requirements', (f) => ({
                      ...f,
                      requirements: { ...f.requirements, [rf.key]: v },
                    }))
                  }
                />
              </div>
            ))}
          </div>
        </Group>
      ))}
    </StepFieldset>
  );
}

// ───────────── Step 5: budget ─────────────

const NOT_CONFIGURED = 'Not configured yet';

/** GET /campaigns/:id/pricing-estimate needs analytics:read (D-035); never called without it. */
function PricingEstimate({ campaignId, allowed }: { campaignId: string; allowed: boolean }) {
  const q = useQuery({
    queryKey: ['pricing-estimate', campaignId],
    queryFn: () => api<PricingEstimateDto>(`/campaigns/${campaignId}/pricing-estimate`),
    enabled: allowed,
  });
  const cell = (c: { status: string; amountMinor: string | null } | undefined) =>
    c && c.status !== 'unconfigured' && c.amountMinor != null
      ? `${money(c.amountMinor) ?? NOT_CONFIGURED} (test only)`
      : NOT_CONFIGURED;
  return (
    <section
      aria-labelledby="pricing-heading"
      className="rounded-card border border-line bg-surface-muted p-4"
    >
      <h3 id="pricing-heading" className="text-base font-semibold text-fg">
        Pricing estimate
      </h3>
      {!allowed ? (
        <p className="mt-2 text-sm text-fg-secondary">{BUDGET_RESTRICTED}</p>
      ) : q.isLoading ? (
        <p className="mt-2 text-sm text-fg-secondary">Loading the estimate…</p>
      ) : q.error ? (
        <p className="mt-2 text-sm text-fg-secondary">
          The estimate could not be loaded. {errText(q.error, '')}
        </p>
      ) : (
        <>
          <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
            <dt className="text-fg-secondary">Reward budget</dt>
            <dd className="tabular text-right text-fg">
              {money(q.data?.requestedRewardBudgetMinor) ?? 'Not set'}
            </dd>
            <dt className="text-fg-secondary">Platform fee</dt>
            <dd className="text-right text-fg">{cell(q.data?.platformFee)}</dd>
            <dt className="text-fg-secondary">Applicable taxes</dt>
            <dd className="text-right text-fg">{cell(q.data?.taxes)}</dd>
            <dt className="text-fg-secondary">Payment processing charges</dt>
            <dd className="text-right text-fg">{cell(q.data?.processingCharges)}</dd>
            <dt className="font-semibold text-fg">Total payable</dt>
            <dd className="text-right font-semibold text-fg">{cell(q.data?.totalPayable)}</dd>
          </dl>
          {q.data?.note && <p className="mt-3 text-xs text-fg-secondary">{q.data.note}</p>}
        </>
      )}
    </section>
  );
}

export function BudgetStep(
  p: StepProps & { headingRef: React.Ref<HTMLHeadingElement>; goTo: (s: BuilderStep) => void },
) {
  const { form, update, errorFor, campaign, canBudget, readOnly } = p;
  const rows = ruleRows(campaign.rewardModel, campaign.rewardRules);
  const saved = money(campaign.budget.requestedRewardBudgetMinor);
  const canReadBudget = campaignCan(campaign, ANALYTICS_PERMISSION);
  return (
    <StepFieldset
      ref={p.headingRef}
      step="budget"
      index={4}
      readOnly={readOnly}
      intro="The reward budget is what you plan to pay creators in total. It is a request: nothing is charged now."
    >
      <StillNeeded status={p.status} />
      {campaign.budget.restricted ? (
        // D-035: the figure is withheld (null) for this role, so no empty field is shown.
        <div className="flex max-w-md flex-col gap-1">
          <p className="text-sm font-medium text-fg">Reward budget</p>
          <p className="text-sm text-fg-secondary">{BUDGET_RESTRICTED}</p>
        </div>
      ) : (
        <div className="max-w-md">
          <TextField
            id="f-budget"
            label="Reward budget (₹)"
            value={form.budget}
            inputMode="decimal"
            max={20}
            readOnly={!canBudget}
            error={errorFor('requestedRewardBudgetMinor')}
            hint={
              canBudget
                ? `In rupees, for example 50000. Saved: ${saved ?? 'not set'}.`
                : `Your role can view the reward budget but not change it. Saved: ${saved ?? 'not set'}.`
            }
            onChange={(v) => update('requestedRewardBudgetMinor', (f) => ({ ...f, budget: v }))}
          />
        </div>
      )}
      <section aria-labelledby="rates-heading" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="rates-heading" className="text-base font-semibold text-fg">
            Reward rates and caps
          </h3>
          {!readOnly && (
            <button
              type="button"
              onClick={() => p.goTo('reward_model')}
              className={`${TAP} rounded-control px-3 text-sm font-semibold text-primary-ink underline-offset-4 hover:underline`}
            >
              Change in the reward model step
            </button>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="text-sm text-fg-secondary">Choose a reward model first.</p>
        ) : (
          <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm md:grid-cols-[minmax(10rem,16rem)_1fr]">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-fg-secondary">{label}</dt>
                <dd className="text-fg">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <PricingEstimate campaignId={campaign.id} allowed={canReadBudget} />
    </StepFieldset>
  );
}

// ───────────── Step 6: schedule ─────────────

export function ScheduleStep(p: StepProps & { headingRef: React.Ref<HTMLHeadingElement> }) {
  const { form, update, errorFor, campaign } = p;
  const s = campaign.schedule;
  const date = (
    key: 'startsAt' | 'endsAt' | 'submissionDeadlineAt' | 'reviewDeadlineAt',
    label: string,
    hint: string,
  ) => (
    <TextField
      id={`f-${key}`}
      type="datetime-local"
      label={label}
      hint={`${hint} Saved: ${whenIst(s[key]) ?? 'not set'}.`}
      value={form[key]}
      error={errorFor(key)}
      onChange={(v) => update(key, (f) => ({ ...f, [key]: v }))}
    />
  );
  const days = (
    key: 'trackingPeriodDays' | 'settlementIntervalDays' | 'holdDurationDays',
    label: string,
    hint: string,
  ) => (
    <TextField
      id={`f-${key}`}
      label={label}
      hint={hint}
      value={form[key]}
      inputMode="numeric"
      max={4}
      error={errorFor(key)}
      onChange={(v) => update(key, (f) => ({ ...f, [key]: v }))}
    />
  );
  return (
    <StepFieldset
      ref={p.headingRef}
      step="schedule"
      index={5}
      readOnly={p.readOnly}
      intro="All times are India Standard Time (IST, UTC+05:30)."
    >
      <StillNeeded status={p.status} />
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {date(
          'startsAt',
          'Start date and time (IST)',
          'Optional. Leave empty to start as soon as it is published.',
        )}
        {date('endsAt', 'End date and time (IST)', 'Required.')}
        {date(
          'submissionDeadlineAt',
          'Submission deadline (IST)',
          'Optional. Must fall between the start and the end.',
        )}
        {date(
          'reviewDeadlineAt',
          'Review deadline (IST)',
          'Optional. When your team finishes reviews.',
        )}
      </div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        {days(
          'trackingPeriodDays',
          'Tracking period (days)',
          'Optional. 1 to 365 days of view tracking per post.',
        )}
        {days(
          'settlementIntervalDays',
          'Settlement interval (days)',
          'Optional. 1 to 90 days between reward settlements.',
        )}
        {days(
          'holdDurationDays',
          'Hold duration (days)',
          'Optional. 0 to 180 days before rewards are released, for quality checks.',
        )}
      </div>
    </StepFieldset>
  );
}

// ───────────── Step 7: visibility ─────────────

export function VisibilityStep(p: StepProps & { headingRef: React.Ref<HTMLHeadingElement> }) {
  const { form, update, errorFor, readOnly } = p;
  const qs = form.applicationQuestions;
  const setQ = (i: number, v: string) =>
    update('applicationQuestions', (f) => ({
      ...f,
      applicationQuestions: f.applicationQuestions.map((q, j) => (j === i ? v : q)),
    }));
  const removeQ = (i: number) =>
    update('applicationQuestions', (f) => ({
      ...f,
      applicationQuestions: f.applicationQuestions.filter((_, j) => j !== i),
    }));
  const addQ = () =>
    update('applicationQuestions', (f) => ({
      ...f,
      applicationQuestions: [...f.applicationQuestions, ''],
    }));
  return (
    <StepFieldset ref={p.headingRef} step="visibility" index={6} readOnly={readOnly}>
      <StillNeeded status={p.status} />
      <RadioCards
        name="visibility"
        legend="Visibility"
        value={form.visibility}
        error={errorFor('visibility')}
        onChange={(v) => update('visibility', (f) => ({ ...f, visibility: v }))}
        options={VISIBILITIES.map((v) => ({
          value: v,
          label: VISIBILITY_LABEL[v],
          hint: VISIBILITY_HINT[v],
        }))}
      />
      {form.visibility === 'APPLICATION_ONLY' && (
        <fieldset className="flex min-w-0 flex-col gap-3 rounded-card border border-line p-4">
          <legend className="px-1 text-base font-semibold text-fg">Application questions</legend>
          <p className="text-xs text-fg-muted">
            Optional. Up to 10 questions creators answer when they apply (3 to 300 characters each).
          </p>
          {qs.length === 0 && <p className="text-sm text-fg-secondary">No questions yet.</p>}
          {qs.map((q, i) => (
            <div key={i} className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <TextField
                  id={`f-question-${i}`}
                  label={`Question ${i + 1}`}
                  value={q}
                  max={300}
                  error={errorFor(`applicationQuestions.${i}`)}
                  onChange={(v) => setQ(i, v)}
                />
              </div>
              {!readOnly && (
                <Button
                  type="button"
                  variant="ghost"
                  className={`${TAP} sm:mb-0`}
                  onClick={() => removeQ(i)}
                >
                  Remove<span className="sr-only"> question {i + 1}</span>
                </Button>
              )}
            </div>
          ))}
          {!readOnly && qs.length < 10 && (
            <div>
              <Button type="button" variant="secondary" className={TAP} onClick={addQ}>
                Add question
              </Button>
            </div>
          )}
        </fieldset>
      )}
      {form.visibility === 'PRIVATE' && (
        <p className="text-sm text-fg-secondary">
          Invite creators from the campaign page (Invitations tab) with a shareable link or by
          creator username.
        </p>
      )}
      <div className="max-w-md">
        <TextField
          id="f-max-creators"
          label="Maximum number of creators"
          hint="Optional. Leave empty for no limit."
          value={form.maxCreators}
          inputMode="numeric"
          max={8}
          error={errorFor('maxCreators')}
          onChange={(v) => update('maxCreators', (f) => ({ ...f, maxCreators: v }))}
        />
      </div>
    </StepFieldset>
  );
}
