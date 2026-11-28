'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  CAMPAIGN_TRANSITIONS,
  EDITABLE_STATUSES,
  canTransition,
  type CampaignStatus,
} from '@clipx/contracts';
import { Alert, Button, Dialog, Field, Textarea, useToast } from '@clipx/ui';
import { api, idempotencyKey } from '@/lib/api';
import { whenIst } from './format';
import { FieldErrorList, TAP, campaignCan, errText, isCode } from './shared';
import type { CampaignDetail } from './types';

type Action =
  'publish' | 'schedule' | 'pause' | 'resume' | 'close-submissions' | 'cancel' | 'archive';

interface ActionDef {
  action: Action;
  label: string;
  to: CampaignStatus;
  /** Source states the API accepts for this action (a subset of CAMPAIGN_TRANSITIONS). */
  from: readonly CampaignStatus[];
  done: string;
  variant: 'primary' | 'secondary' | 'destructive';
  confirm?: { title: string; description: string; confirmLabel: string };
}

const BRAND_CANCELLABLE: readonly CampaignStatus[] = [
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'FUNDING_REQUIRED',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
  'SUBMISSIONS_CLOSED',
];

const ACTIONS: ActionDef[] = [
  {
    action: 'publish',
    label: 'Publish',
    to: 'SCHEDULED',
    from: ['APPROVED', 'FUNDING_REQUIRED'],
    done: 'Campaign published. It goes live at its start time.',
    variant: 'primary',
  },
  {
    action: 'schedule',
    label: 'Schedule',
    to: 'SCHEDULED',
    from: ['APPROVED', 'FUNDING_REQUIRED'],
    done: 'Campaign scheduled.',
    variant: 'secondary',
  },
  {
    action: 'pause',
    label: 'Pause',
    to: 'PAUSED',
    from: ['ACTIVE'],
    done: 'Campaign paused. Creators were told new submissions are on hold.',
    variant: 'secondary',
  },
  {
    action: 'resume',
    label: 'Resume',
    to: 'ACTIVE',
    from: ['PAUSED'],
    done: 'Campaign resumed.',
    variant: 'primary',
  },
  {
    action: 'close-submissions',
    label: 'Close submissions',
    to: 'SUBMISSIONS_CLOSED',
    from: ['ACTIVE', 'PAUSED'],
    done: 'Submissions closed.',
    variant: 'secondary',
    confirm: {
      title: 'Close submissions?',
      description:
        'Creators can no longer submit new posts. Work already submitted keeps its accepted rules.',
      confirmLabel: 'Close submissions',
    },
  },
  {
    action: 'cancel',
    label: 'Cancel campaign',
    to: 'CANCELLED',
    from: BRAND_CANCELLABLE,
    done: 'Campaign cancelled.',
    variant: 'destructive',
    confirm: {
      title: 'Cancel this campaign?',
      description:
        'Creators can no longer join or submit, and the campaign cannot be restarted. This cannot be undone.',
      confirmLabel: 'Cancel campaign',
    },
  },
  {
    action: 'archive',
    label: 'Archive',
    to: 'ARCHIVED',
    from: ['COMPLETED', 'CANCELLED', 'REJECTED'],
    done: 'Campaign archived.',
    variant: 'secondary',
  },
];

/** Actions offered for a status, from the shared transition table (STATE_MACHINES §1). */
export function availableActions(status: CampaignStatus): ActionDef[] {
  return ACTIONS.filter(
    (a) => a.from.includes(status) && CAMPAIGN_TRANSITIONS[status].includes(a.to),
  ).filter((a) => canTransition(status, a.to));
}

const linkCls = (primary: boolean) =>
  primary
    ? `${TAP} inline-flex items-center justify-center rounded-control bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-hover`
    : `${TAP} inline-flex items-center justify-center rounded-control border border-line-control bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-muted`;

export function LifecycleActions({ campaign }: { campaign: CampaignDetail }) {
  const qc = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [confirming, setConfirming] = useState<ActionDef | 'delete' | null>(null);
  const [reason, setReason] = useState('');

  const status = campaign.status;
  const canPublish = campaignCan(campaign, 'campaign:publish');
  const canCreate = campaignCan(campaign, 'campaign:create');
  const canUpdate = campaignCan(campaign, 'campaign:update');
  const editable = EDITABLE_STATUSES.includes(status);
  // Null only for roles without analytics:read (D-035), which cannot publish either.
  const funded = campaign.budget.funding?.status === 'simulated_funded';
  const startsAt = campaign.schedule.startsAt;
  const futureStart = !!startsAt && new Date(startsAt).getTime() > Date.now();
  const actions = canPublish
    ? availableActions(status).filter((a) => a.action !== 'schedule' || futureStart)
    : [];

  const refresh = (c?: CampaignDetail) => {
    if (c) qc.setQueryData(['campaign', campaign.id], c);
    void qc.invalidateQueries({ queryKey: ['campaign', campaign.id] });
    void qc.invalidateQueries({ queryKey: ['campaign-budget', campaign.id] });
    void qc.invalidateQueries({ queryKey: ['campaign-activity', campaign.id] });
    void qc.invalidateQueries({ queryKey: ['campaign-history', campaign.id] });
    void qc.invalidateQueries({ queryKey: ['campaign-rule-versions', campaign.id] });
    void qc.invalidateQueries({ queryKey: ['org-campaigns'] });
  };

  const run = async (a: ActionDef) => {
    setBusy(a.action);
    setError(null);
    try {
      const res = await api<CampaignDetail>(`/campaigns/${campaign.id}/${a.action}`, {
        method: 'POST',
        body: {
          expectedVersion: campaign.version,
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        },
        headers: { 'Idempotency-Key': idempotencyKey() },
      });
      refresh(res);
      setConfirming(null);
      setReason('');
      toast(a.done, 'success');
    } catch (e) {
      setConfirming(null);
      if (isCode(e, 'CAMPAIGN_VERSION_CONFLICT')) {
        refresh();
        setError(
          new Error(
            'The campaign changed since this page loaded. We refreshed it; try again if the action still applies.',
          ),
        );
      } else {
        setError(e);
      }
    } finally {
      setBusy(null);
    }
  };

  const duplicate = async () => {
    setBusy('duplicate');
    setError(null);
    try {
      const copy = await api<CampaignDetail>(`/campaigns/${campaign.id}/duplicate`, {
        method: 'POST',
        body: {},
        headers: { 'Idempotency-Key': idempotencyKey() },
      });
      void qc.invalidateQueries({ queryKey: ['org-campaigns'] });
      toast('A draft copy was created. Dates and review state are not copied.', 'success');
      router.push(`/brand/campaigns/${copy.id}/edit`);
    } catch (e) {
      setError(e);
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy('delete');
    setError(null);
    try {
      await api(`/campaigns/${campaign.id}`, { method: 'DELETE' });
      void qc.invalidateQueries({ queryKey: ['org-campaigns'] });
      toast('Draft deleted.', 'success');
      router.push('/brand/campaigns');
    } catch (e) {
      setConfirming(null);
      setError(e);
      setBusy(null);
    }
  };

  const message =
    error instanceof Error && !('code' in error)
      ? error.message
      : isCode(error, 'CAMPAIGN_NOT_FUNDED')
        ? 'This campaign has no funding recorded yet, so it cannot be published.'
        : errText(error, 'That action did not work. Please try again.');

  const confirmDef = confirming && confirming !== 'delete' ? confirming : null;

  return (
    <section aria-labelledby="actions-heading" className="flex flex-col gap-3">
      <h2 id="actions-heading" className="sr-only">
        Campaign actions
      </h2>
      <div className="flex flex-wrap gap-2">
        {editable && (
          <Link
            href={`/brand/campaigns/${campaign.id}/edit`}
            className={linkCls(status === 'DRAFT')}
          >
            {canUpdate
              ? status === 'DRAFT'
                ? 'Continue in builder'
                : 'Edit in builder'
              : 'View in builder'}
          </Link>
        )}
        {actions.map((a) => {
          const needsFunding = a.to === 'SCHEDULED' && !funded;
          return (
            <Button
              key={a.action}
              variant={a.variant}
              className={TAP}
              loading={busy === a.action}
              disabled={!!busy || needsFunding}
              aria-describedby={needsFunding ? 'publish-needs-funding' : undefined}
              onClick={() => (a.confirm ? setConfirming(a) : run(a))}
            >
              {a.label}
            </Button>
          );
        })}
        {canCreate && (
          <Button
            variant="secondary"
            className={TAP}
            loading={busy === 'duplicate'}
            disabled={!!busy}
            onClick={duplicate}
          >
            Duplicate
          </Button>
        )}
        {status === 'DRAFT' && canUpdate && (
          <Button
            variant="ghost"
            className={TAP}
            disabled={!!busy}
            onClick={() => setConfirming('delete')}
          >
            Delete draft
          </Button>
        )}
      </div>
      {actions.some((a) => a.to === 'SCHEDULED') && !funded && (
        <p id="publish-needs-funding" className="text-sm text-fg-secondary">
          Publishing needs recorded funding. Real funding arrives with payments; in a test
          environment you can record simulated funding below.
        </p>
      )}
      {actions.some((a) => a.to === 'SCHEDULED') && funded && (
        <p className="text-sm text-fg-secondary">
          {futureStart
            ? `Publish or schedule: the campaign goes live at its start time, ${whenIst(startsAt)}.`
            : 'Publish: the start time has not been set or has passed, so the campaign goes live as soon as the scheduler runs.'}
        </p>
      )}
      {!canPublish && availableActions(status).length > 0 && (
        <p className="text-sm text-fg-secondary">
          Your role cannot publish, pause or cancel campaigns. Ask an owner or admin.
        </p>
      )}
      {status === 'PENDING_REVIEW' && (
        <p className="text-sm text-fg-secondary">
          The CLIPX review team is checking this campaign. You will get a notification when they
          decide.
        </p>
      )}
      {status === 'SUBMISSIONS_CLOSED' && (
        <p className="text-sm text-fg-secondary">
          Ending and settling a campaign arrive with content tracking and rewards.
        </p>
      )}
      {error != null && (
        <Alert tone="danger">
          <p>{message}</p>
          <FieldErrorList error={error} />
        </Alert>
      )}

      <Dialog
        open={!!confirmDef}
        onClose={() => setConfirming(null)}
        title={confirmDef?.confirm?.title ?? ''}
        description={confirmDef?.confirm?.description}
        footer={
          <>
            <Button variant="secondary" className={TAP} onClick={() => setConfirming(null)}>
              {confirmDef?.action === 'cancel' ? 'Keep campaign' : 'Go back'}
            </Button>
            <Button
              variant={confirmDef?.variant === 'destructive' ? 'destructive' : 'primary'}
              className={TAP}
              loading={!!confirmDef && busy === confirmDef.action}
              onClick={() => confirmDef && run(confirmDef)}
            >
              {confirmDef?.confirm?.confirmLabel}
            </Button>
          </>
        }
      >
        <Field
          id="transition-reason"
          label="Reason (optional)"
          hint="Saved in the campaign activity log."
        >
          {(p) => (
            <Textarea
              {...p}
              value={reason}
              maxLength={1000}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </Dialog>

      <Dialog
        open={confirming === 'delete'}
        onClose={() => setConfirming(null)}
        title="Delete this draft?"
        description="The draft is removed from your campaign list. This cannot be undone."
        footer={
          <>
            <Button variant="secondary" className={TAP} onClick={() => setConfirming(null)}>
              Keep draft
            </Button>
            <Button
              variant="destructive"
              className={TAP}
              loading={busy === 'delete'}
              onClick={remove}
            >
              Delete draft
            </Button>
          </>
        }
      />
    </section>
  );
}
