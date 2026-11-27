'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  SIMULATED_CONNECTION_LABEL,
  type CampaignSummaryDto,
  type MembershipDto,
  type MembershipStatus,
} from '@clipx/contracts';
import { Alert, Badge, Button, EmptyState, SimulatedBadge, Skeleton } from '@clipx/ui';
import { apiWithMeta } from '@/lib/api';
import {
  CAMPAIGN_STATUS_LABEL,
  MEMBERSHIP_STATUS_LABEL,
  formatDate,
} from '@/components/marketplace/format';
import { errorText } from '@/components/marketplace/hooks';
import { LeaveCampaignButton } from '@/components/marketplace/join-action';
import { StatusFilter } from './status-filter';

type Row = { membership: MembershipDto; campaign: CampaignSummaryDto };
type Filter = MembershipStatus | 'ALL';

const VIA = { OPEN_JOIN: 'Open join', APPLICATION: 'Application', INVITATION: 'Invitation' };

/** /creator/campaigns: the creator's memberships (GET /creators/me/campaigns), leave action. */
export function MyCampaigns() {
  const [status, setStatus] = useState<Filter>('ACTIVE');
  const list = useInfiniteQuery({
    queryKey: ['my-campaigns', status],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: '20' });
      if (status !== 'ALL') q.set('status', status);
      if (pageParam) q.set('cursor', pageParam);
      return apiWithMeta<Row[]>(`/creators/me/campaigns?${q.toString()}`);
    },
    getNextPageParam: (last) => last.meta?.pagination?.nextCursor ?? null,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">My campaigns</h1>
          <p className="mt-1 text-sm text-fg-secondary">
            Campaigns you have joined. Applications waiting for a decision are under{' '}
            <Link
              href="/creator/applications"
              className="font-medium text-primary-ink underline underline-offset-4"
            >
              My applications
            </Link>
            .
          </p>
        </div>
        <Button asChild variant="secondary" className="h-11">
          <Link href="/creator/discover">Find campaigns</Link>
        </Button>
      </div>
      <StatusFilter<Filter>
        label="Show memberships"
        value={status}
        onChange={setStatus}
        options={[
          { value: 'ACTIVE', label: 'Active' },
          { value: 'LEFT', label: 'Left' },
          { value: 'REMOVED', label: 'Removed' },
          { value: 'ALL', label: 'All' },
        ]}
      />
      <div aria-live="polite" className="sr-only">
        {list.isLoading ? 'Loading campaigns' : `${rows.length} campaigns shown`}
      </div>
      {list.isLoading && (
        <div aria-busy="true" className="flex flex-col gap-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      )}
      {list.error && (
        <Alert tone="danger" className="flex flex-col items-start gap-3">
          {errorText(list.error, 'Your campaigns could not be loaded.')}
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11"
            onClick={() => void list.refetch()}
          >
            Try again
          </Button>
        </Alert>
      )}
      {!list.isLoading && !list.error && rows.length === 0 && (
        <EmptyState
          title={status === 'ACTIVE' ? 'You have not joined a campaign yet' : 'Nothing here'}
          description={
            status === 'ACTIVE'
              ? 'Browse live campaigns and join the ones that fit your content.'
              : 'No memberships with this status.'
          }
          action={
            <Button asChild className="h-11">
              <Link href="/creator/discover">Discover campaigns</Link>
            </Button>
          }
        />
      )}
      <ul className="flex flex-col gap-3">
        {rows.map(({ membership: m, campaign: c }) => {
          const ms = MEMBERSHIP_STATUS_LABEL[m.status];
          return (
            <li
              key={m.id}
              className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm text-fg-secondary">{c.brandName}</p>
                <h2 className="mt-0.5 break-words text-base font-semibold text-fg">
                  <Link href={`/creator/campaigns/${c.id}`} className="hover:underline">
                    {c.title}
                  </Link>
                </h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Badge tone={ms.tone}>{ms.label}</Badge>
                  <Badge>Campaign: {CAMPAIGN_STATUS_LABEL[c.status]}</Badge>
                  {m.platformConnection?.simulated && (
                    <SimulatedBadge label={SIMULATED_CONNECTION_LABEL} />
                  )}
                </div>
                <p className="mt-2 text-xs text-fg-muted">
                  Joined {formatDate(m.joinedAt)} via {VIA[m.joinedVia].toLowerCase()}
                  {m.leftAt ? ` · Left ${formatDate(m.leftAt)}` : ''}
                </p>
              </div>
              {m.status === 'ACTIVE' && (
                <div className="shrink-0">
                  <LeaveCampaignButton campaignId={c.id} title={c.title} size="sm" />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {list.hasNextPage && (
        <Button
          variant="secondary"
          className="h-11 self-center"
          loading={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Load more
        </Button>
      )}
    </div>
  );
}
