'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock } from 'lucide-react';
import type { JoinStatus, MembershipDto } from '@clipx/contracts';
import { Alert, Button, Dialog, Field, Textarea, cn, useToast } from '@clipx/ui';
import { api, ApiError } from '@/lib/api';
import { ApplyDialog } from './apply-dialog';
import { formatDate } from './format';
import { useSandboxConnections, useViewer } from './hooks';
import { JoinProblem } from './join-errors';
import type { CampaignDetailView, MembershipStatusView } from './types';

export type ActionState = JoinStatus | 'loading' | 'check_failed';

/**
 * The viewer's primary action on a campaign (MS §10.4), derived only from backend data:
 * GET /campaigns/:id/membership for signed-in viewers, the campaign status for visitors.
 */
export function useCampaignAction(campaign: CampaignDetailView) {
  const viewer = useViewer();
  const qc = useQueryClient();
  const toast = useToast();
  const membership = useQuery({
    queryKey: ['membership', campaign.id],
    enabled: !!viewer.user,
    queryFn: () => api<MembershipStatusView>(`/campaigns/${campaign.id}/membership`),
  });
  const [problem, setProblem] = useState<{ code: string; message: string } | null>(null);
  const [applyOpen, setApplyOpen] = useState(false);

  const blocker = membership.data?.joinBlocker ?? null;
  const needsConnection =
    blocker?.code === 'SOCIAL_ACCOUNT_NOT_CONNECTED' ||
    problem?.code === 'SOCIAL_ACCOUNT_NOT_CONNECTED';
  const sandbox = useSandboxConnections(viewer.isCreator && needsConnection);

  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['membership', campaign.id] }),
      qc.invalidateQueries({ queryKey: ['campaign'] }),
      qc.invalidateQueries({ queryKey: ['discover'] }),
      qc.invalidateQueries({ queryKey: ['my-campaigns'] }),
      qc.invalidateQueries({ queryKey: ['my-applications'] }),
      qc.invalidateQueries({ queryKey: ['creator-dashboard'] }),
    ]);

  const join = useMutation({
    mutationFn: () => api<MembershipDto>(`/campaigns/${campaign.id}/join`, { method: 'POST' }),
    onMutate: () => setProblem(null),
    onSuccess: async () => {
      toast(`You joined ${campaign.title}.`, 'success');
      await refresh();
    },
    onError: (e) => {
      setProblem(
        e instanceof ApiError
          ? { code: e.code, message: e.message }
          : { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' },
      );
      void qc.invalidateQueries({ queryKey: ['membership', campaign.id] });
    },
  });

  let state: ActionState;
  if (viewer.loading || (viewer.user && membership.isLoading)) state = 'loading';
  else if (!viewer.user)
    state = campaign.status === 'ACTIVE' ? 'sign_in_required' : 'not_accepting';
  else if (membership.data) state = membership.data.joinStatus;
  else state = 'check_failed';

  return {
    state,
    viewer,
    membership,
    blocker,
    problem,
    join,
    applyOpen,
    setApplyOpen,
    sandboxAvailable: !!sandbox.data,
    refresh,
  };
}

export type CampaignAction = ReturnType<typeof useCampaignAction>;

/** The one primary button (or link) for the current state; no button without an action. */
export function PrimaryAction({
  campaign,
  action,
  className,
}: {
  campaign: CampaignDetailView;
  action: CampaignAction;
  className?: string;
}) {
  const pathname = usePathname();
  const cls = cn('h-12 w-full', className);
  switch (action.state) {
    case 'loading':
      return (
        <Button className={cls} disabled>
          Checking your eligibility…
        </Button>
      );
    case 'check_failed':
      return (
        <Button
          variant="secondary"
          className={cls}
          onClick={() => void action.membership.refetch()}
          loading={action.membership.isFetching}
        >
          Check again
        </Button>
      );
    case 'sign_in_required':
      return (
        <Button asChild className={cls}>
          <Link href={`/login?next=${encodeURIComponent(pathname)}`}>
            {campaign.visibility === 'APPLICATION_ONLY' ? 'Log in to apply' : 'Log in to join'}
          </Link>
        </Button>
      );
    case 'eligible_to_join':
    case 'invited':
      return (
        <Button
          className={cls}
          loading={action.join.isPending}
          onClick={() => action.join.mutate()}
        >
          {action.state === 'invited' ? 'Accept invitation and join' : 'Join campaign'}
        </Button>
      );
    case 'application_required':
      return (
        <Button className={cls} onClick={() => action.setApplyOpen(true)} aria-haspopup="dialog">
          Apply to join
        </Button>
      );
    case 'application_pending':
      return (
        <Button asChild variant="secondary" className={cls}>
          <Link href="/creator/applications">View my application</Link>
        </Button>
      );
    case 'joined':
      return pathname.startsWith('/creator') ? (
        <Button className={cls} disabled aria-describedby={`${campaign.id}-submit-note`}>
          Submit content (opens with tracking)
        </Button>
      ) : (
        <Button asChild variant="secondary" className={cls}>
          <Link href={`/creator/campaigns/${campaign.id}`}>Open in my workspace</Link>
        </Button>
      );
    case 'not_eligible':
      return (
        <Button className={cls} disabled aria-describedby={`${campaign.id}-action-notice`}>
          {action.blocker?.code === 'SOCIAL_ACCOUNT_NOT_CONNECTED'
            ? 'Joining not possible yet'
            : 'Not eligible to join'}
        </Button>
      );
    case 'not_accepting':
      return (
        <Button className={cls} disabled aria-describedby={`${campaign.id}-action-notice`}>
          Not accepting creators
        </Button>
      );
  }
}

/** Explanation under the action: blockers, pending application, membership, request errors. */
export function ActionNotice({
  campaign,
  action,
}: {
  campaign: CampaignDetailView;
  action: CampaignAction;
}) {
  const pathname = usePathname();
  const m = action.membership.data;
  return (
    <div id={`${campaign.id}-action-notice`} aria-live="polite" className="flex flex-col gap-3">
      {action.problem && (
        <JoinProblem
          code={action.problem.code}
          message={action.problem.message}
          sandboxAvailable={action.sandboxAvailable}
          tone="danger"
        />
      )}
      {!action.problem && action.state === 'not_eligible' && action.blocker && (
        <JoinProblem
          code={action.blocker.code}
          message={action.blocker.message}
          sandboxAvailable={action.sandboxAvailable}
        />
      )}
      {action.state === 'check_failed' && (
        <Alert tone="danger">
          We could not check whether you can join this campaign. Check your connection and try
          again.
        </Alert>
      )}
      {action.state === 'not_accepting' && (
        <p className="text-sm text-fg-secondary">
          {action.blocker?.message ?? 'This campaign is not accepting new creators right now.'}
        </p>
      )}
      {action.state === 'sign_in_required' && (
        <p className="text-sm text-fg-secondary">
          New to CLIPX?{' '}
          <Link
            href="/register/creator"
            className="font-medium text-primary-ink underline underline-offset-4"
          >
            Create a free creator account
          </Link>
          . Creators never pay to join a campaign.
        </p>
      )}
      {action.state === 'application_pending' && (
        <p className="flex items-start gap-2 text-sm text-fg">
          <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            Your application is with the brand
            {m?.application ? ` (sent ${formatDate(m.application.createdAt)})` : ''}. You can
            withdraw it while it is pending.
          </span>
        </p>
      )}
      {action.state === 'joined' && (
        <p className="flex items-start gap-2 text-sm text-fg">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          <span>
            You are a member of this campaign
            {m?.membership ? ` since ${formatDate(m.membership.joinedAt)}` : ''}.
          </span>
        </p>
      )}
      {action.state === 'joined' && pathname.startsWith('/creator') && (
        <p id={`${campaign.id}-submit-note`} className="text-xs text-fg-muted">
          Content submission and view tracking open when social integrations launch.
        </p>
      )}
      {action.state === 'invited' && m?.invitation && (
        <p className="text-sm text-fg-secondary">
          You were invited to this private campaign. The invitation expires on{' '}
          {formatDate(m.invitation.expiresAt)}.
        </p>
      )}
      {/* Stays mounted while applying is possible: closing restores focus and keeps the draft. */}
      {(action.state === 'application_required' || action.applyOpen) && (
        <ApplyDialog
          open={action.applyOpen}
          onClose={() => action.setApplyOpen(false)}
          campaign={campaign}
          sandboxAvailable={action.sandboxAvailable}
          onApplied={() => {
            action.setApplyOpen(false);
            void action.refresh();
          }}
        />
      )}
    </div>
  );
}

/** Leave a campaign (ACTIVE -> LEFT); confirmation with an optional reason. */
export function LeaveCampaignButton({
  campaignId,
  title,
  onLeft,
  size = 'md',
}: {
  campaignId: string;
  title: string;
  onLeft?: () => void;
  size?: 'sm' | 'md';
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const leave = useMutation({
    mutationFn: () =>
      api<MembershipDto>(`/campaigns/${campaignId}/leave`, {
        method: 'POST',
        body: reason.trim() ? { reason: reason.trim() } : {},
      }),
    onSuccess: async () => {
      setOpen(false);
      toast(`You left ${title}.`, 'success');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['membership', campaignId] }),
        qc.invalidateQueries({ queryKey: ['my-campaigns'] }),
        qc.invalidateQueries({ queryKey: ['campaign'] }),
        qc.invalidateQueries({ queryKey: ['creator-dashboard'] }),
        qc.invalidateQueries({ queryKey: ['discover'] }),
      ]);
      onLeft?.();
    },
  });
  return (
    <>
      <Button
        variant="secondary"
        size={size}
        className="min-h-11"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        Leave campaign
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`Leave ${title}?`}
        description="You can join again later if the campaign is still open and you are eligible."
        footer={
          <>
            <Button variant="ghost" className="h-11" onClick={() => setOpen(false)}>
              Stay in campaign
            </Button>
            <Button
              variant="destructive"
              className="h-11"
              loading={leave.isPending}
              onClick={() => leave.mutate()}
            >
              Leave campaign
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {leave.error && (
            <Alert tone="danger">
              {leave.error instanceof ApiError
                ? leave.error.message
                : 'Could not leave the campaign. Try again.'}
            </Alert>
          )}
          <Field
            id={`leave-${campaignId}`}
            label="Reason (optional)"
            hint="Recorded with this change."
          >
            {(p) => (
              <Textarea
                {...p}
                rows={2}
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            )}
          </Field>
        </div>
      </Dialog>
    </>
  );
}
