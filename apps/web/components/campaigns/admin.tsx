'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import {
  CAMPAIGN_STATUSES,
  SUSPENDABLE_STATUSES,
  SUSPENSION_VISIBLE_STATUSES,
  type CampaignStatus,
} from '@clipx/contracts';
import {
  Alert,
  Breadcrumbs,
  Button,
  Card,
  CursorPagination,
  Dialog,
  EmptyState,
  Field,
  Input,
  Label,
  PayoutBadge,
  Select,
  Skeleton,
  SimulatedBadge,
  useToast,
} from '@clipx/ui';
import { api, apiWithMeta, ApiError, idempotencyKey } from '@/lib/api';
import { ReasonField, apiReasonError, reasonError as checkReason } from '../admin/reason';
import { CONTENT_TYPE_LABEL, STATUS_LABEL, VISIBILITY_LABEL, money, whenIst } from './format';
import {
  CampaignStatusBadge,
  FieldErrorList,
  LoadError,
  PageHeader,
  TAP,
  errText,
  firstPage,
  isCode,
  nextPage,
  prevPage,
  useActiveOrg,
  useCampaign,
  type CursorState,
} from './shared';
import { CampaignSummary } from './summary';
import type { AdminCampaignRow, CampaignDetail } from './types';

const PAYOUT = {
  CPM: 'cpm',
  FIXED_PER_POST: 'per_post',
  RETAINER: 'retainer',
  REWARD_POOL: 'pool',
} as const;

/** Reviewers (admin:campaigns:review) see every non-draft state. */
const REVIEW_STATUSES = CAMPAIGN_STATUSES.filter((s) => s !== 'DRAFT');

export const ADMIN_APPROVALS_DISABLED =
  'Admin approvals are disabled in this environment (administrator 2FA is required before production).';

const SUSPEND_ONLY_NOTE =
  'Your role can suspend campaigns. Approving, rejecting and reinstating need the campaign reviewer permission.';

/**
 * D-035: approve, reject and reinstate need admin:campaigns:review; suspend needs
 * admin:campaigns:suspend. A suspend-only holder (risk reviewer) may list and open only the
 * states it can suspend from, plus suspended campaigns.
 */
function useCampaignStaff() {
  const access = useActiveOrg();
  const canReview = access.platform.includes('admin:campaigns:review');
  const canSuspend = access.platform.includes('admin:campaigns:suspend');
  const statuses: readonly CampaignStatus[] = canReview
    ? REVIEW_STATUSES
    : SUSPENSION_VISIBLE_STATUSES;
  return {
    loading: access.loading,
    canReview,
    canSuspend,
    canOpen: canReview || canSuspend,
    suspendOnly: canSuspend && !canReview,
    statuses,
  };
}

function NoReviewAccess() {
  return (
    <Alert tone="info">
      Your role cannot review or suspend campaigns. Reviewing needs the campaign reviewer
      permission; suspending needs the campaign suspension permission.
    </Alert>
  );
}

/** /admin/campaigns: the review queue (GET /admin/campaigns). */
export function AdminCampaignQueue() {
  const staff = useCampaignStaff();
  const router = useRouter();
  const params = useSearchParams();
  const raw = params.get('status') ?? 'PENDING_REVIEW';
  const status = (staff.statuses as readonly string[]).includes(raw)
    ? (raw as CampaignStatus)
    : 'PENDING_REVIEW';
  const [page, setPage] = useState<CursorState>(firstPage);
  const selectId = useId();
  const hintId = useId();

  const q = useQuery({
    queryKey: ['admin-campaigns', status, page.cursor],
    enabled: staff.canOpen,
    queryFn: () =>
      apiWithMeta<AdminCampaignRow[]>(
        `/admin/campaigns?status=${status}&limit=20${page.cursor ? `&cursor=${page.cursor}` : ''}`,
      ),
  });

  const header = (
    <PageHeader
      title="Campaign review"
      description={
        staff.suspendOnly
          ? 'Campaigns you can suspend, and suspended campaigns, oldest first. You cannot act on campaigns of an organization you belong to.'
          : 'Campaigns waiting for a decision, oldest first. You cannot review campaigns of an organization you belong to.'
      }
    />
  );
  if (staff.loading) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (!staff.canOpen) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <NoReviewAccess />
      </div>
    );
  }
  const rows = q.data?.data ?? [];
  const next = q.data?.meta?.pagination?.nextCursor ?? null;

  return (
    <div className="flex flex-col gap-6">
      {header}
      {staff.suspendOnly && <Alert tone="info">{SUSPEND_ONLY_NOTE}</Alert>}
      <div className="flex w-full flex-col gap-1.5 sm:w-64">
        <Label htmlFor={selectId}>Status</Label>
        <Select
          id={selectId}
          className={TAP}
          value={status}
          aria-describedby={staff.suspendOnly ? hintId : undefined}
          onChange={(e) => {
            setPage(firstPage);
            router.replace(`/admin/campaigns?status=${e.target.value}`, { scroll: false });
          }}
        >
          {staff.statuses.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
        {staff.suspendOnly && (
          <p id={hintId} className="text-xs text-fg-muted">
            Only states a campaign can be suspended from, and suspended campaigns.
          </p>
        )}
      </div>
      {q.isLoading ? (
        <div aria-busy="true">
          <span className="sr-only">Loading the review queue</span>
          <Skeleton className="h-40 w-full" />
        </div>
      ) : q.error ? (
        <LoadError what="the review queue" error={q.error} onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={`No campaigns ${status === 'PENDING_REVIEW' ? 'waiting for review' : `with status “${STATUS_LABEL[status]}”`}`}
          description={
            status === 'PENDING_REVIEW'
              ? 'New submissions appear here.'
              : 'Campaigns in this state appear here.'
          }
        />
      ) : (
        <>
          <ul aria-label="Campaigns" className="flex flex-col gap-3">
            {rows.map((c) => (
              <li key={c.id}>
                <article className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4">
                  <h2 className="text-base font-semibold break-words text-fg">
                    <Link
                      href={`/admin/campaigns/${c.id}`}
                      className="underline-offset-4 hover:underline focus-visible:underline"
                    >
                      {c.title}
                    </Link>
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <CampaignStatusBadge status={c.status} />
                    {c.rewardModel && <PayoutBadge model={PAYOUT[c.rewardModel]} />}
                    <span className="text-xs text-fg-secondary">
                      {VISIBILITY_LABEL[c.visibility]}
                    </span>
                  </div>
                  <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm min-[480px]:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <dt className="text-xs text-fg-muted">Organization</dt>
                      <dd className="break-words text-fg">
                        {c.organization.name}
                        {c.brand ? ` · ${c.brand.name}` : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-fg-muted">Content type</dt>
                      <dd className="text-fg">
                        {c.contentType ? CONTENT_TYPE_LABEL[c.contentType] : 'Not set'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-fg-muted">Requested budget</dt>
                      <dd className="tabular text-fg">
                        {money(c.requestedRewardBudgetMinor) ?? 'Not set'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-fg-muted">Submitted</dt>
                      <dd className="text-fg">
                        {whenIst(c.submittedForReviewAt) ?? 'Not recorded'}
                      </dd>
                    </div>
                  </dl>
                </article>
              </li>
            ))}
          </ul>
          <CursorPagination
            label="Review queue pages"
            hasPrevious={page.stack.length > 0}
            hasNext={!!next}
            onPrevious={() => setPage(prevPage(page))}
            onNext={() => next && setPage(nextPage(page, next))}
          />
        </>
      )}
    </div>
  );
}

type Decision = 'approve' | 'reject' | 'suspend' | 'reinstate';

/**
 * Every decision needs a reason (MS §38, D-035); it is stored in the audit log. For approve
 * and reject it is also the review note the brand sees.
 */
const DECISIONS: Record<
  Decision,
  {
    label: string;
    title: string;
    description: string;
    reasonLabel: string;
    reasonHint: string;
    variant: 'primary' | 'secondary' | 'destructive';
    done: string;
  }
> = {
  approve: {
    label: 'Approve',
    title: 'Approve this campaign?',
    description:
      'The brand is notified and sees your note. The campaign then needs funding before it can be published.',
    reasonLabel: 'Review note (required, shown to the brand)',
    reasonHint: 'For example what you checked. Also recorded in the audit log.',
    variant: 'primary',
    done: 'Campaign approved.',
  },
  reject: {
    label: 'Reject',
    title: 'Reject this campaign?',
    description: 'The brand sees your reason and can edit the campaign and submit it again.',
    reasonLabel: 'Reason (required, shown to the brand)',
    reasonHint: 'Say what to change. Also recorded in the audit log.',
    variant: 'destructive',
    done: 'Campaign rejected.',
  },
  suspend: {
    label: 'Suspend',
    title: 'Suspend this campaign?',
    description: 'The campaign stops until it is reinstated. The brand sees your reason.',
    reasonLabel: 'Reason (required, shown to the brand)',
    reasonHint: 'Also recorded in the audit log.',
    variant: 'destructive',
    done: 'Campaign suspended.',
  },
  reinstate: {
    label: 'Reinstate',
    title: 'Reinstate this campaign?',
    description: 'The campaign returns to the state it was in before it was suspended.',
    reasonLabel: 'Reason (required, recorded in the audit log)',
    reasonHint: 'For example what was resolved.',
    variant: 'primary',
    done: 'Campaign reinstated.',
  },
};

/** Decisions this staff member may make in this state; actions the role lacks are hidden. */
function decisionsFor(
  status: CampaignStatus,
  staff: { canReview: boolean; canSuspend: boolean },
): Decision[] {
  const out: Decision[] = [];
  if (staff.canReview && status === 'PENDING_REVIEW') out.push('approve', 'reject');
  if (staff.canSuspend && SUSPENDABLE_STATUSES.includes(status)) out.push('suspend');
  if (staff.canReview && status === 'SUSPENDED') out.push('reinstate');
  return out;
}

/** /admin/campaigns/[id]: the full campaign (GET /campaigns/:id as reviewer) and decisions. */
export function AdminCampaignReview({ id }: { id: string }) {
  const staff = useCampaignStaff();
  // A suspend-only holder gets 404 for states outside SUSPENSION_VISIBLE_STATUSES.
  const q = useCampaign(id);
  const qc = useQueryClient();
  const toast = useToast();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [disabled, setDisabled] = useState(false);
  const [reauthOpen, setReauthOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [reauthBusy, setReauthBusy] = useState(false);
  const pending = useRef<{ decision: Decision; reason: string } | null>(null);

  if (staff.loading || q.isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <span className="sr-only">Loading the campaign</span>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!staff.canOpen) return <NoReviewAccess />;
  if (q.error || !q.data) {
    return <LoadError what="this campaign" error={q.error} onRetry={() => q.refetch()} />;
  }
  const c: CampaignDetail = q.data;
  const options = decisionsFor(c.status, staff);
  const funding = c.budget.funding;
  const def = decision ? DECISIONS[decision] : null;

  const send = async (d: Decision, r: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const res = await api<CampaignDetail>(`/admin/campaigns/${c.id}/${d}`, {
        method: 'POST',
        body: { expectedVersion: c.version, reason: r },
        headers: { 'Idempotency-Key': idempotencyKey() },
      });
      qc.setQueryData(['campaign', c.id], res);
      void qc.invalidateQueries({ queryKey: ['admin-campaigns'] });
      setDecision(null);
      setReason('');
      pending.current = null;
      toast(DECISIONS[d].done, 'success');
    } catch (e) {
      if (isCode(e, 'REAUTHENTICATION_REQUIRED')) {
        pending.current = { decision: d, reason: r };
        setDecision(null);
        setPassword('');
        setPasswordError(undefined);
        setReauthOpen(true);
      } else if (isCode(e, 'VALIDATION_FAILED') && apiReasonError(e)) {
        // The API refused the reason: reopen the decision with the API's message on the field.
        setDecision(d);
        setReason(r);
        setReasonError(apiReasonError(e));
      } else if (isCode(e, 'FEATURE_DISABLED')) {
        setDecision(null);
        setDisabled(true);
      } else if (isCode(e, 'CAMPAIGN_VERSION_CONFLICT')) {
        setDecision(null);
        await qc.invalidateQueries({ queryKey: ['campaign', c.id] });
        setError(
          new Error(
            'The campaign changed while you were reviewing it. It was reloaded; check it and decide again.',
          ),
        );
      } else {
        setDecision(null);
        setError(e);
      }
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => {
    if (!decision || !def) return;
    const invalid = checkReason(reason);
    if (invalid) {
      setReasonError(invalid);
      return;
    }
    setReasonError(undefined);
    void send(decision, reason.trim());
  };

  const reauthenticate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setPasswordError('Enter your password');
      return;
    }
    setReauthBusy(true);
    setPasswordError(undefined);
    try {
      await api('/auth/reauthenticate', { method: 'POST', body: { password }, noRefresh: true });
      setReauthOpen(false);
      setPassword('');
      const p = pending.current;
      if (p) await send(p.decision, p.reason);
    } catch (err) {
      setPasswordError(
        err instanceof ApiError && err.status === 401
          ? 'That password is not correct.'
          : errText(err, 'Could not confirm your password. Please try again.'),
      );
    } finally {
      setReauthBusy(false);
    }
  };

  const message =
    error instanceof Error && !(error instanceof ApiError)
      ? error.message
      : errText(error, 'The decision was not saved. Please try again.');

  return (
    <div className="flex flex-col gap-6">
      <Breadcrumbs
        items={[{ label: 'Campaign review', href: '/admin/campaigns' }, { label: c.title }]}
      />
      <PageHeader
        title={c.title}
        badges={<CampaignStatusBadge status={c.status} />}
        description={`Submitted ${whenIst(c.submittedForReviewAt) ?? 'at an unknown time'}${
          c.reviewedAt ? ` · Last reviewed ${whenIst(c.reviewedAt)}` : ''
        }`}
      />

      {disabled && <Alert tone="warning">{ADMIN_APPROVALS_DISABLED}</Alert>}
      {error != null && (
        <Alert tone="danger">
          <p>{message}</p>
          <FieldErrorList error={error} />
        </Alert>
      )}

      <Card className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-fg">Decision</h2>
        {staff.suspendOnly && <p className="text-sm text-fg-secondary">{SUSPEND_ONLY_NOTE}</p>}
        {options.length === 0 ? (
          <p className="text-sm text-fg-secondary">
            No decision your role can make applies in this state.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {options.map((d) => (
              <Button
                key={d}
                variant={DECISIONS[d].variant}
                className={TAP}
                disabled={busy || disabled}
                onClick={() => {
                  setReason('');
                  setReasonError(undefined);
                  setDecision(d);
                }}
              >
                {DECISIONS[d].label}
              </Button>
            ))}
          </div>
        )}
        <p className="text-xs text-fg-muted">
          Decisions need your password again if you have not confirmed it in the last few minutes.
        </p>
        {c.reviewNote && (
          <div className="rounded-control border border-line bg-surface-muted px-4 py-3 text-sm">
            <p className="font-medium text-fg">Previous review note</p>
            <p className="mt-1 whitespace-pre-line text-fg-secondary">{c.reviewNote}</p>
          </div>
        )}
        {/* A simulated amount always carries the badge next to it (D-022, criterion 23). */}
        <p className="flex flex-wrap items-center gap-2 text-sm text-fg-secondary">
          Funding:{' '}
          {funding?.status === 'simulated_funded' ? (
            <>
              <span className="tabular font-medium text-fg">
                {money(funding.simulatedAmountMinor) ?? 'Not available'}
              </span>
              <SimulatedBadge label={funding.label} />
            </>
          ) : funding ? (
            'none recorded'
          ) : (
            'not shown to your role'
          )}
        </p>
      </Card>

      <section aria-labelledby="review-details" className="flex flex-col gap-3">
        <h2 id="review-details" className="text-lg font-semibold text-fg">
          Campaign details
        </h2>
        {c.builder && c.builder.some((s) => !s.complete) && (
          <Alert tone="warning">
            Some builder steps are incomplete:{' '}
            {c.builder
              .filter((s) => !s.complete)
              .map((s) => s.step.replace('_', ' '))
              .join(', ')}
            .
          </Alert>
        )}
        <CampaignSummary campaign={c} />
      </section>

      <Dialog
        open={!!def}
        onClose={() => setDecision(null)}
        title={def?.title ?? ''}
        description={def?.description}
        footer={
          <>
            <Button variant="secondary" className={TAP} onClick={() => setDecision(null)}>
              Go back
            </Button>
            <Button
              variant={def?.variant === 'destructive' ? 'destructive' : 'primary'}
              className={TAP}
              loading={busy}
              onClick={confirm}
            >
              {def?.label}
            </Button>
          </>
        }
      >
        <ReasonField
          id="decision-reason"
          label={def?.reasonLabel ?? 'Reason (required)'}
          hint={def?.reasonHint}
          value={reason}
          onChange={setReason}
          error={reasonError}
        />
      </Dialog>

      <Dialog
        open={reauthOpen}
        onClose={() => {
          setReauthOpen(false);
          pending.current = null;
        }}
        title="Confirm your password"
        description="Review decisions are sensitive. Enter your password to continue; this lasts a few minutes."
      >
        <form onSubmit={reauthenticate} noValidate className="flex flex-col gap-4">
          <Field id="reauth-password" label="Password" error={passwordError}>
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="current-password"
                className={TAP}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              className={TAP}
              onClick={() => {
                setReauthOpen(false);
                pending.current = null;
              }}
            >
              Cancel
            </Button>
            <Button type="submit" className={TAP} loading={reauthBusy || busy}>
              Confirm and continue
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
