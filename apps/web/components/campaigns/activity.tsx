'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { CheckCircle2, Circle, CircleDot } from 'lucide-react';
import type { CampaignStatus } from '@clipx/contracts';
import { Card, CursorPagination, EmptyState, Skeleton, cn } from '@clipx/ui';
import { apiWithMeta } from '@/lib/api';
import { STATUS_LABEL, human, statusLabel, whenIst } from './format';
import {
  ACTIVITY_RESTRICTED,
  ANALYTICS_PERMISSION,
  LoadError,
  campaignCan,
  firstPage,
  nextPage,
  prevPage,
  type CursorState,
} from './shared';
import type { ActivityDto, CampaignDetail } from './types';

const ACTION_LABEL: Record<string, string> = {
  'campaign.created': 'Campaign created',
  'campaign.draft_saved': 'Draft saved',
  'campaign.returned_to_draft': 'Moved back to draft for changes',
  'campaign.submitted_for_review': 'Submitted for review',
  'campaign.approved': 'Approved by CLIPX review',
  'campaign.funding_required': 'Waiting for funding',
  'campaign.rejected': 'Not approved by CLIPX review',
  'campaign.published': 'Published',
  'campaign.scheduled': 'Scheduled',
  'campaign.activated': 'Went live',
  'campaign.paused': 'Paused',
  'campaign.resumed': 'Resumed',
  'campaign.submissions_closed': 'Submissions closed',
  'campaign.cancelled': 'Cancelled',
  'campaign.archived': 'Archived',
  'campaign.suspended': 'Suspended by CLIPX',
  'campaign.reinstated': 'Reinstated by CLIPX',
  'campaign.duplicated': 'Created as a copy',
  'campaign.deleted': 'Draft deleted',
  'campaign.asset_added': 'File added',
  'campaign.asset_removed': 'File removed',
  'campaign.creators_exported': 'Creator list exported',
  'campaign.sandbox_funding_recorded': 'Simulated funding recorded (test only, no money moved)',
};

export const actionLabel = (a: string) => ACTION_LABEL[a] ?? human(a.replace(/^campaign\./, ''));

const actorName = (a: ActivityDto['actor']) =>
  a.type === 'admin'
    ? 'CLIPX review team'
    : a.type === 'system'
      ? 'CLIPX (automatic)'
      : (a.displayName ?? 'A team member');

const transitionOf = (a: ActivityDto) => {
  const m = a.metadata ?? {};
  const from = typeof m.from === 'string' ? m.from : null;
  const to = typeof m.to === 'string' ? m.to : null;
  const reason = typeof m.reason === 'string' && m.reason ? m.reason : null;
  return { from, to, reason };
};

function ActivityItem({ a }: { a: ActivityDto }) {
  const t = transitionOf(a);
  const changed = Array.isArray(a.metadata?.changedFields)
    ? (a.metadata.changedFields as unknown[]).filter((x): x is string => typeof x === 'string')
    : [];
  return (
    <li className="flex flex-col gap-0.5 border-b border-line py-3 last:border-b-0">
      <p className="text-sm font-medium text-fg">{actionLabel(a.action)}</p>
      {t.from && t.to && (
        <p className="text-sm text-fg-secondary">
          {statusLabel(t.from)} → {statusLabel(t.to)}
        </p>
      )}
      {changed.length > 0 && (
        <p className="text-xs break-words text-fg-secondary">
          Changed: {changed.map((c) => human(c)).join(', ')}
        </p>
      )}
      {t.reason && <p className="text-sm text-fg-secondary">Reason: {t.reason}</p>}
      <p className="text-xs text-fg-muted">
        {actorName(a.actor)} · <time dateTime={a.createdAt}>{whenIst(a.createdAt)}</time>
      </p>
    </li>
  );
}

/** Activity tab: the campaign's audit trail (GET /campaigns/:id/activity, cursor paged). */
export function ActivityTab({ campaignId }: { campaignId: string }) {
  const [page, setPage] = useState<CursorState>(firstPage);
  const q = useQuery({
    queryKey: ['campaign-activity', campaignId, page.cursor],
    queryFn: () =>
      apiWithMeta<ActivityDto[]>(
        `/campaigns/${campaignId}/activity?limit=25${page.cursor ? `&cursor=${page.cursor}` : ''}`,
      ),
  });
  if (q.isLoading) return <Skeleton className="h-48 w-full" />;
  if (q.error) return <LoadError what="the activity" error={q.error} onRetry={() => q.refetch()} />;
  const rows = q.data?.data ?? [];
  const next = q.data?.meta?.pagination?.nextCursor ?? null;
  if (rows.length === 0) return <EmptyState title="No activity yet" />;
  return (
    <div className="flex flex-col gap-4">
      <ol
        aria-label="Campaign activity, newest first"
        className="rounded-card border border-line bg-surface px-4"
      >
        {rows.map((a) => (
          <ActivityItem key={a.id} a={a} />
        ))}
      </ol>
      <CursorPagination
        label="Activity pages"
        hasPrevious={page.stack.length > 0}
        hasNext={!!next}
        onPrevious={() => setPage(prevPage(page))}
        onNext={() => next && setPage(nextPage(page, next))}
      />
    </div>
  );
}

const PATH: CampaignStatus[] = [
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'FUNDING_REQUIRED',
  'SCHEDULED',
  'ACTIVE',
  'SUBMISSIONS_CLOSED',
  'SETTLING',
  'COMPLETED',
];

/**
 * Lifecycle position plus dated status changes from the audit trail. The trail needs
 * analytics:read (D-035); without it the position still shows (from the current status) and
 * the history is replaced by a short explanation.
 */
export function StatusTimeline({ campaign }: { campaign: CampaignDetail }) {
  const canReadHistory = campaignCan(campaign, ANALYTICS_PERMISSION);
  const q = useQuery({
    queryKey: ['campaign-history', campaign.id],
    queryFn: () => apiWithMeta<ActivityDto[]>(`/campaigns/${campaign.id}/activity?limit=100`),
    enabled: canReadHistory,
  });
  const rows = q.data?.data ?? [];
  const transitions = rows.filter((a) => {
    const t = transitionOf(a);
    return (
      (t.from && t.to) ||
      a.action === 'campaign.created' ||
      a.action === 'campaign.sandbox_funding_recorded'
    );
  });
  const reached = new Set<string>(['DRAFT']);
  for (const a of transitions) {
    const t = transitionOf(a);
    if (t.to) reached.add(t.to);
  }
  const current = campaign.status === 'PAUSED' ? 'ACTIVE' : campaign.status;
  const onPath = PATH.includes(current);
  const currentIndex = onPath ? PATH.indexOf(current) : -1;

  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-fg">Status</h2>
      <ol
        aria-label="Campaign lifecycle"
        className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2 lg:grid-cols-3"
      >
        {PATH.map((s, i) => {
          const isCurrent = s === current && onPath;
          const done = !isCurrent && (reached.has(s) || (onPath && i < currentIndex));
          return (
            <li
              key={s}
              aria-current={isCurrent ? 'step' : undefined}
              className={cn(
                'flex min-h-11 items-center gap-2 rounded-control border px-3 py-2 text-sm',
                isCurrent
                  ? 'border-primary font-semibold text-fg'
                  : 'border-line text-fg-secondary',
              )}
            >
              {isCurrent ? (
                <CircleDot className="size-4 shrink-0 text-primary-ink" aria-hidden />
              ) : done ? (
                <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden />
              ) : (
                <Circle className="size-4 shrink-0 text-fg-muted" aria-hidden />
              )}
              <span className="min-w-0 flex-1">
                {STATUS_LABEL[s]}
                {isCurrent && campaign.status === 'PAUSED' && ' (paused now)'}
              </span>
              <span className="text-xs font-normal">
                {isCurrent
                  ? 'Current'
                  : done
                    ? 'Done'
                    : s === 'SETTLING' || s === 'COMPLETED'
                      ? 'Later phase'
                      : 'Not yet'}
              </span>
            </li>
          );
        })}
      </ol>
      {!onPath && (
        <p className="text-sm text-fg">
          Current state: <strong>{statusLabel(campaign.status)}</strong>
          {campaign.status === 'SUSPENDED' && campaign.statusBeforeSuspension
            ? ` (was ${statusLabel(campaign.statusBeforeSuspension).toLowerCase()})`
            : ''}
        </p>
      )}
      {campaign.reviewNote && (
        <div className="rounded-control border border-line bg-surface-muted px-4 py-3 text-sm">
          <p className="font-medium text-fg">Reviewer note</p>
          <p className="mt-1 whitespace-pre-line text-fg-secondary">{campaign.reviewNote}</p>
        </div>
      )}
      <div>
        <h3 className="text-base font-semibold text-fg">History</h3>
        {!canReadHistory ? (
          <p className="mt-2 text-sm text-fg-secondary">{ACTIVITY_RESTRICTED}</p>
        ) : q.isLoading ? (
          <Skeleton className="mt-2 h-20 w-full" />
        ) : q.error ? (
          <p className="mt-2 text-sm text-fg-secondary">The history could not be loaded.</p>
        ) : transitions.length === 0 ? (
          <p className="mt-2 text-sm text-fg-secondary">No status changes yet.</p>
        ) : (
          <ol aria-label="Status changes, newest first" className="mt-1">
            {transitions.map((a) => (
              <ActivityItem key={a.id} a={a} />
            ))}
          </ol>
        )}
      </div>
    </Card>
  );
}
