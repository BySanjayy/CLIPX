'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, Circle } from 'lucide-react';
import {
  BUILDER_STEPS,
  EDITABLE_STATUSES,
  type BuilderStep,
  type CampaignStatus,
  type RewardModel,
} from '@clipx/contracts';
import { Alert, Breadcrumbs, Button, Checkbox, Progress, Skeleton, cn, useToast } from '@clipx/ui';
import { api, ApiError, idempotencyKey } from '@/lib/api';
import {
  buildPatch,
  formFromDetail,
  keyOfPath,
  type FormState,
  type PatchKey,
} from './builder-form';
import {
  BasicsStep,
  BudgetStep,
  ContentTypeStep,
  RequirementsStep,
  RewardModelStep,
  ScheduleStep,
  StepFieldset,
  VisibilityStep,
  type StepProps,
} from './builder-steps';
import { STEP_LABEL, statusLabel } from './format';
import {
  CampaignStatusBadge,
  LoadError,
  PageHeader,
  TAP,
  campaignCan,
  errText,
  isCode,
  useCampaign,
} from './shared';
import { CampaignSummary } from './summary';
import type { BuilderStatusDto, CampaignDetail } from './types';

type SaveState =
  | { kind: 'idle' }
  | { kind: 'pending' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'invalid'; message?: string }
  | { kind: 'error'; message: string };

const SAVE_TEXT: Record<SaveState['kind'], string> = {
  idle: 'All changes saved',
  pending: 'Changes not saved yet',
  saving: 'Saving…',
  saved: 'All changes saved',
  invalid: 'Some changes are not saved. Fix the highlighted fields.',
  error: 'Could not save.',
};

const AUTOSAVE_DELAY_MS = 800;

/**
 * R-4 (D-036): the API accepts submit-for-review only from DRAFT, and a REJECTED campaign
 * returns to DRAFT on its next saved change (builder save, or adding or removing a file: C20).
 */
export const REJECTED_SUBMIT_TEXT =
  'Change the campaign details or files the reviewer asked about; you can submit again after saving a change.';

/** /brand/campaigns/[id]/edit: the eight-step builder with backend autosave (MS §15, D-027). */
export function CampaignBuilderScreen({ id }: { id: string }) {
  const campaign = useCampaign(id);
  const qc = useQueryClient();
  const [generation, setGeneration] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  /** Reload the server copy and restart the form (version conflict or state change). */
  const reload = useCallback(
    async (reason: 'conflict' | 'state') => {
      await qc.invalidateQueries({ queryKey: ['campaign', id] });
      await qc.invalidateQueries({ queryKey: ['builder-status', id] });
      await qc.refetchQueries({ queryKey: ['campaign', id] });
      setNotice(
        reason === 'conflict'
          ? 'This campaign was changed somewhere else (another tab or a teammate), so your last change was not saved. We loaded the latest version. Check it and make that change again.'
          : 'This campaign changed state and was reloaded.',
      );
      setGeneration((g) => g + 1);
    },
    [id, qc],
  );

  if (campaign.isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <span className="sr-only">Loading the campaign builder</span>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  if (campaign.error || !campaign.data) {
    return (
      <LoadError what="this campaign" error={campaign.error} onRetry={() => campaign.refetch()} />
    );
  }
  return (
    <Builder
      key={`${id}-${generation}`}
      initial={campaign.data}
      notice={notice}
      onDismissNotice={() => setNotice(null)}
      onReload={reload}
    />
  );
}

function Builder({
  initial,
  notice,
  onDismissNotice,
  onReload,
}: {
  initial: CampaignDetail;
  notice: string | null;
  onDismissNotice: () => void;
  onReload: (reason: 'conflict' | 'state') => Promise<void>;
}) {
  const id = initial.id;
  const qc = useQueryClient();
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const live = useCampaign(id).data ?? initial;

  const stepParam = params.get('step');
  const step: BuilderStep = (BUILDER_STEPS as readonly string[]).includes(stepParam ?? '')
    ? (stepParam as BuilderStep)
    : 'basics';
  const stepIndex = BUILDER_STEPS.indexOf(step);

  const editableStatus = EDITABLE_STATUSES.includes(live.status as CampaignStatus);
  const canUpdate = campaignCan(live, 'campaign:update');
  const canBudget = campaignCan(live, 'campaign:budget:update') && editableStatus;
  const readOnly = !editableStatus || !canUpdate;

  const [form, setForm] = useState<FormState>(() => formFromDetail(initial));
  const formRef = useRef(form);
  const version = useRef(initial.version);
  const dirty = useRef(new Set<PatchKey>());
  const blocked = useRef(new Set<PatchKey>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  const [clearedFrom, setClearedFrom] = useState<RewardModel | null>(null);
  const [stepsOpen, setStepsOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const builder = useQuery({
    queryKey: ['builder-status', id],
    queryFn: () => api<BuilderStatusDto>(`/campaigns/${id}/builder-status`),
  });
  const steps = builder.data?.steps;
  const stepStatus = (s: BuilderStep) => steps?.find((x) => x.step === s);
  const completeCount = steps?.filter((s) => s.complete).length ?? 0;

  const dropErrors = (prev: Record<string, string>, keys: PatchKey[]) => {
    const next = { ...prev };
    for (const k of Object.keys(next)) if (keys.includes(keyOfPath(k))) delete next[k];
    return next;
  };

  /** One save round: sends every dirty, unblocked field in one PATCH with If-Match. */
  const saveOnce = async (): Promise<void> => {
    const keys = [...dirty.current].filter((k) => !blocked.current.has(k));
    if (keys.length === 0) {
      if (dirty.current.size === 0) setSave((s) => (s.kind === 'pending' ? { kind: 'saved' } : s));
      return;
    }
    const { patch, sent, errors: clientErrors } = buildPatch(formRef.current, keys);
    setErrors((prev) => ({ ...dropErrors(prev, keys), ...clientErrors }));
    const hasClientErrors = Object.keys(clientErrors).length > 0;
    if (sent.length === 0) {
      setSave(hasClientErrors ? { kind: 'invalid' } : { kind: 'saved' });
      return;
    }
    for (const k of sent) dirty.current.delete(k);
    setSave({ kind: 'saving' });
    try {
      const res = await api<CampaignDetail>(`/campaigns/${id}`, {
        method: 'PATCH',
        body: patch,
        headers: { 'If-Match': `"${version.current}"` },
      });
      version.current = res.version;
      qc.setQueryData(['campaign', id], res);
      // A saved change moves a REJECTED campaign back to DRAFT (C20): reload its status.
      if (live.status === 'REJECTED') void qc.invalidateQueries({ queryKey: ['campaign', id] });
      void qc.invalidateQueries({ queryKey: ['builder-status', id] });
      void qc.invalidateQueries({ queryKey: ['pricing-estimate', id] });
      void qc.invalidateQueries({ queryKey: ['org-campaigns'] });
      if (dirty.current.size > 0 && [...dirty.current].some((k) => !blocked.current.has(k))) {
        setSave({ kind: 'pending' });
      } else if (hasClientErrors || blocked.current.size > 0) {
        setSave({ kind: 'invalid' });
      } else {
        setSave({ kind: 'saved' });
      }
    } catch (e) {
      if (isCode(e, 'CAMPAIGN_VERSION_CONFLICT')) {
        await onReload('conflict');
        return;
      }
      if (isCode(e, 'INVALID_CAMPAIGN_TRANSITION')) {
        await onReload('state');
        return;
      }
      if (e instanceof ApiError && Object.keys(e.fields).length > 0 && e.status !== 403) {
        // Hold back only the fields the API rejected; save the others again straight away.
        const implicated = new Set(Object.keys(e.fields).map(keyOfPath));
        const bad = sent.filter((k) => implicated.has(k));
        for (const k of sent) dirty.current.add(k);
        setErrors((prev) => ({ ...prev, ...e.fields }));
        if (bad.length > 0) {
          for (const k of bad) blocked.current.add(k);
          setSave({ kind: 'invalid', message: e.message });
          if (bad.length < sent.length) schedule(0);
        } else {
          setSave({ kind: 'error', message: e.message });
        }
        return;
      }
      for (const k of sent) dirty.current.add(k);
      setSave({
        kind: 'error',
        message: errText(e, 'Check your connection. Your changes are kept on this page.'),
      });
    }
  };
  const saveRef = useRef(saveOnce);
  saveRef.current = saveOnce;

  /** Save now and wait for every queued save to finish. */
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const run = () => saveRef.current();
    chain.current = chain.current.then(run, run);
    return chain.current;
  }, []);

  const schedule = (ms = AUTOSAVE_DELAY_MS) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), ms);
  };

  const update: StepProps['update'] = (key, mutate) => {
    if (readOnly && !(key === 'requestedRewardBudgetMinor' && canBudget)) return;
    const next = mutate(formRef.current);
    formRef.current = next;
    setForm(next);
    dirty.current.add(key);
    blocked.current.delete(key);
    setErrors((prev) => dropErrors(prev, [key]));
    setSave({ kind: 'pending' });
    schedule();
  };

  const switchModel = (m: RewardModel) => {
    const prev = formRef.current.rewardModel;
    if (prev === m) return;
    const hadValues = Object.values(formRef.current.rewardRules).some((v) => v.trim() !== '');
    // Switching never carries the previous model's settings (BR-202).
    dirty.current.delete('rewardRules');
    blocked.current.delete('rewardRules');
    setErrors((p) => dropErrors(p, ['rewardRules']));
    update('rewardModel', (f) => ({ ...f, rewardModel: m, rewardRules: {} }));
    setClearedFrom(prev && hadValues ? prev : null);
  };

  const errorFor = (path: string) =>
    errors[path] ?? Object.entries(errors).find(([k]) => k.startsWith(`${path}.`))?.[1];

  // Warn before leaving with unsaved changes; save when the tab is hidden.
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty.current.size > 0) e.preventDefault();
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden' && dirty.current.size > 0) void flush();
    };
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('visibilitychange', hidden);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [flush]);

  // Focus the step heading after moving between steps (not on first load).
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  const goTo = (s: BuilderStep) => {
    void flush();
    setStepsOpen(false);
    router.replace(`/brand/campaigns/${id}/edit?step=${s}`, { scroll: true });
  };

  const props: StepProps = {
    form,
    campaign: live,
    update,
    errorFor,
    errors,
    readOnly,
    canBudget,
    status: stepStatus(step),
  };

  const saveText =
    save.kind === 'error' || (save.kind === 'invalid' && save.message)
      ? `${SAVE_TEXT[save.kind]} ${save.kind === 'error' ? save.message : (save.message ?? '')}`.trim()
      : SAVE_TEXT[save.kind];

  return (
    <div className="flex flex-col gap-6">
      <Breadcrumbs
        items={[
          { label: 'Campaigns', href: '/brand/campaigns' },
          { label: live.title, href: `/brand/campaigns/${id}` },
          { label: 'Builder' },
        ]}
      />
      <PageHeader
        title={live.title}
        badges={<CampaignStatusBadge status={live.status} />}
        description="Changes save automatically as you type."
        actions={
          <Link
            href={`/brand/campaigns/${id}`}
            onClick={() => void flush()}
            className={`${TAP} inline-flex items-center rounded-control border border-line-control bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-muted`}
          >
            Campaign overview
          </Link>
        }
      />

      {notice && (
        <Alert tone="warning">
          <p>{notice}</p>
          <Button variant="secondary" size="sm" className={`${TAP} mt-2`} onClick={onDismissNotice}>
            Dismiss
          </Button>
        </Alert>
      )}
      {!editableStatus && (
        <Alert tone="info">
          This campaign is {statusLabel(live.status).toLowerCase()}. Only drafts and campaigns that
          were not approved can be edited, so the builder is read only.{' '}
          <Link
            href={`/brand/campaigns/${id}`}
            className="font-semibold text-primary-ink underline"
          >
            Go to the campaign overview
          </Link>
          .
        </Alert>
      )}
      {editableStatus && !canUpdate && (
        <Alert tone="info">Your role can view this campaign but cannot edit it.</Alert>
      )}
      {live.status === 'REJECTED' && (
        <Alert tone="warning">
          <p className="font-medium">Not approved: reviewer note</p>
          <p className="mt-1 whitespace-pre-line" data-testid="review-note">
            {live.reviewNote ?? 'The reviewer did not leave a note.'}
          </p>
          <p className="mt-1 text-fg-secondary">{REJECTED_SUBMIT_TEXT}</p>
        </Alert>
      )}

      <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p className="font-medium text-fg">
            {builder.isLoading
              ? 'Checking your progress…'
              : `${completeCount} of ${BUILDER_STEPS.length} steps complete`}
          </p>
          <p
            id="autosave-status"
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className={cn(
              'text-sm',
              save.kind === 'error' || save.kind === 'invalid'
                ? 'font-medium text-danger'
                : 'text-fg-secondary',
            )}
          >
            {saveText}
          </p>
        </div>
        <Progress value={completeCount} max={BUILDER_STEPS.length} label="Builder steps complete" />
        {save.kind === 'error' && (
          <div>
            <Button variant="secondary" size="sm" className={TAP} onClick={() => void flush()}>
              Try saving again
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <nav aria-label="Campaign builder steps" className="min-w-0">
          <button
            type="button"
            className={`${TAP} flex w-full items-center justify-between gap-2 rounded-control border border-line-control bg-surface px-3 text-left text-sm font-medium text-fg lg:hidden`}
            aria-expanded={stepsOpen}
            aria-controls="builder-step-list"
            onClick={() => setStepsOpen((o) => !o)}
          >
            <span>
              Step {stepIndex + 1} of 8: {STEP_LABEL[step]}
            </span>
            <ChevronDown
              className={cn('size-4 shrink-0 transition-transform', stepsOpen && 'rotate-180')}
              aria-hidden
            />
          </button>
          <ol
            id="builder-step-list"
            className={cn('mt-2 flex-col gap-1 lg:mt-0 lg:flex', stepsOpen ? 'flex' : 'hidden')}
          >
            {BUILDER_STEPS.map((s, i) => {
              const st = stepStatus(s);
              const current = s === step;
              return (
                <li key={s}>
                  <button
                    type="button"
                    aria-current={current ? 'step' : undefined}
                    onClick={() => goTo(s)}
                    className={cn(
                      `${TAP} flex w-full items-center gap-2 rounded-control px-3 py-2 text-left text-sm`,
                      current
                        ? 'bg-surface-muted font-semibold text-fg ring-1 ring-primary'
                        : 'text-fg-secondary hover:bg-surface-muted hover:text-fg',
                    )}
                  >
                    {st?.complete ? (
                      <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
                    ) : (
                      <Circle className="size-4 shrink-0 text-fg-muted" aria-hidden />
                    )}
                    <span className="min-w-0 flex-1">
                      {i + 1}. {STEP_LABEL[s]}
                    </span>
                    <span className="shrink-0 text-xs font-normal text-fg-muted">
                      {st ? (st.complete ? 'Complete' : 'To do') : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="flex min-w-0 flex-col gap-6 rounded-card border border-line bg-surface p-4 sm:p-6">
          {step === 'basics' && <BasicsStep {...props} headingRef={headingRef} />}
          {step === 'content_type' && <ContentTypeStep {...props} headingRef={headingRef} />}
          {step === 'reward_model' && (
            <RewardModelStep
              {...props}
              headingRef={headingRef}
              switchModel={switchModel}
              clearedFrom={clearedFrom}
            />
          )}
          {step === 'requirements' && <RequirementsStep {...props} headingRef={headingRef} />}
          {step === 'budget' && (
            <BudgetStep
              {...props}
              readOnly={readOnly && !canBudget}
              headingRef={headingRef}
              goTo={goTo}
            />
          )}
          {step === 'schedule' && <ScheduleStep {...props} headingRef={headingRef} />}
          {step === 'visibility' && <VisibilityStep {...props} headingRef={headingRef} />}
          {step === 'review' && (
            <ReviewStep
              campaign={live}
              steps={steps}
              headingRef={headingRef}
              readOnly={readOnly}
              canSubmit={campaignCan(live, 'campaign:publish')}
              flush={flush}
              hasUnsaved={() => dirty.current.size > 0}
              version={() => version.current}
              goTo={goTo}
              onSubmitted={(c) => {
                qc.setQueryData(['campaign', id], c);
                void qc.invalidateQueries({ queryKey: ['org-campaigns'] });
                toast(
                  'Submitted for review. You will be notified when a reviewer decides.',
                  'success',
                );
                router.push(`/brand/campaigns/${id}`);
              }}
              onConflict={() => onReload('conflict')}
              refreshStatus={() => builder.refetch()}
            />
          )}

          <div className="flex flex-wrap justify-between gap-2 border-t border-line pt-4">
            {stepIndex > 0 ? (
              <Button
                type="button"
                variant="secondary"
                className={TAP}
                onClick={() => goTo(BUILDER_STEPS[stepIndex - 1]!)}
              >
                Previous step
              </Button>
            ) : (
              <span />
            )}
            {stepIndex < BUILDER_STEPS.length - 1 && (
              <Button
                type="button"
                className={TAP}
                onClick={() => goTo(BUILDER_STEPS[stepIndex + 1]!)}
              >
                Next step
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ───────────── Step 8: review and submit ─────────────

const ACCEPTANCES = [
  {
    key: 'acceptContentRights',
    label:
      'I confirm that we hold the rights to the brand material, music and footage shared in this campaign.',
  },
  {
    key: 'acceptCampaignPolicy',
    label: 'I accept the CLIPX campaign policy for this campaign.',
  },
  {
    key: 'acceptCommercialTerms',
    label: 'I accept the commercial terms for running this campaign.',
  },
] as const;

function ReviewStep({
  campaign,
  steps,
  headingRef,
  readOnly,
  canSubmit,
  flush,
  hasUnsaved,
  version,
  goTo,
  onSubmitted,
  onConflict,
  refreshStatus,
}: {
  campaign: CampaignDetail;
  steps: BuilderStatusDto['steps'] | undefined;
  headingRef: React.Ref<HTMLHeadingElement>;
  readOnly: boolean;
  canSubmit: boolean;
  flush: () => Promise<void>;
  hasUnsaved: () => boolean;
  version: () => number;
  goTo: (s: BuilderStep) => void;
  onSubmitted: (c: CampaignDetail) => void;
  onConflict: () => Promise<void>;
  refreshStatus: () => Promise<unknown>;
}) {
  const [accepted, setAccepted] = useState<Record<string, boolean>>({});
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showIncomplete, setShowIncomplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = useRef(idempotencyKey());
  const incomplete = (steps ?? []).filter((s) => s.step !== 'review' && !s.complete);
  const isDraft = campaign.status === 'DRAFT';
  // Shown, but not offered, until a saved change moves the campaign back to DRAFT (R-4).
  const rejected = campaign.status === 'REJECTED';

  const submit = async () => {
    setSubmitError(null);
    if (!ACCEPTANCES.every((a) => accepted[a.key])) {
      setAcceptError('Tick all three confirmations to submit the campaign for review.');
      return;
    }
    setAcceptError(null);
    setBusy(true);
    await flush();
    if (hasUnsaved()) {
      setBusy(false);
      setSubmitError('Some changes are not saved yet. Fix the highlighted fields first.');
      return;
    }
    try {
      const res = await api<CampaignDetail>(`/campaigns/${campaign.id}/submit-for-review`, {
        method: 'POST',
        body: {
          expectedVersion: version(),
          acceptContentRights: true,
          acceptCampaignPolicy: true,
          acceptCommercialTerms: true,
        },
        headers: { 'Idempotency-Key': key.current },
      });
      onSubmitted(res);
    } catch (e) {
      key.current = idempotencyKey();
      setBusy(false);
      if (isCode(e, 'CAMPAIGN_INCOMPLETE')) {
        await refreshStatus();
        setShowIncomplete(true);
        setSubmitError('Some steps are incomplete. Finish them, then submit again.');
      } else if (isCode(e, 'CAMPAIGN_VERSION_CONFLICT')) {
        await onConflict();
      } else {
        setSubmitError(errText(e, 'Could not submit the campaign. Please try again.'));
      }
    }
  };

  return (
    <StepFieldset
      ref={headingRef}
      step="review"
      index={7}
      readOnly={false}
      intro="Check the saved campaign below. Submitting sends it to the CLIPX review team; you cannot edit it while it is in review."
    >
      {incomplete.length > 0 && (
        <Alert tone={showIncomplete ? 'danger' : 'info'}>
          <p className="font-medium">
            {incomplete.length === 1 ? 'One step is' : `${incomplete.length} steps are`} not
            complete
          </p>
          <ul className="mt-2 flex flex-col gap-2">
            {incomplete.map((s) => (
              <li key={s.step}>
                <button
                  type="button"
                  onClick={() => goTo(s.step)}
                  className="min-h-11 text-left font-semibold text-primary-ink underline underline-offset-4"
                >
                  {STEP_LABEL[s.step]}
                </button>
                <ul className="list-disc pl-5 text-fg-secondary">
                  {s.errors.map((er, i) => (
                    <li key={`${er.field}-${i}`}>{er.message}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Alert>
      )}

      <CampaignSummary campaign={campaign} onEdit={readOnly ? undefined : goTo} />

      {isDraft && !readOnly && (
        <fieldset
          className="flex min-w-0 flex-col gap-1 rounded-card border border-line p-4"
          aria-describedby={acceptError ? 'acceptances-error' : 'acceptances-hint'}
        >
          <legend className="px-1 text-base font-semibold text-fg">Confirmations</legend>
          <p id="acceptances-hint" className="text-xs text-fg-muted">
            All three are required. Your acceptance is recorded with the current version of each
            document; the final legal text is still being prepared.
          </p>
          {ACCEPTANCES.map((a) => (
            <Checkbox
              key={a.key}
              label={a.label}
              checked={!!accepted[a.key]}
              required
              aria-invalid={acceptError && !accepted[a.key] ? true : undefined}
              onChange={(e) => setAccepted((s) => ({ ...s, [a.key]: e.target.checked }))}
            />
          ))}
          {acceptError && (
            <p id="acceptances-error" role="alert" className="text-xs font-medium text-danger">
              {acceptError}
            </p>
          )}
        </fieldset>
      )}

      {submitError && <Alert tone="danger">{submitError}</Alert>}

      {(isDraft || rejected) && !readOnly && (
        <div className="flex flex-col gap-2">
          <div>
            <Button
              type="button"
              className={TAP}
              loading={busy}
              disabled={!canSubmit || rejected}
              aria-describedby={
                rejected ? 'submit-rejected-hint' : !canSubmit ? 'submit-role-hint' : undefined
              }
              onClick={submit}
            >
              Submit for review
            </Button>
          </div>
          {rejected ? (
            <p id="submit-rejected-hint" className="text-sm text-fg-secondary">
              {REJECTED_SUBMIT_TEXT}
            </p>
          ) : (
            !canSubmit && (
              <p id="submit-role-hint" className="text-sm text-fg-secondary">
                Your role cannot submit campaigns for review. Ask an owner or admin of this
                organization.
              </p>
            )
          )}
        </div>
      )}
    </StepFieldset>
  );
}
