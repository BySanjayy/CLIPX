'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Plus } from 'lucide-react';
import { CAMPAIGN_STATUSES, type CampaignStatus } from '@clipx/contracts';
import { CursorPagination, EmptyState, Label, PayoutBadge, Select, Skeleton } from '@clipx/ui';
import { apiWithMeta } from '@/lib/api';
import { STATUS_LABEL, VISIBILITY_LABEL, money, whenIst } from './format';
import {
  BUDGET_RESTRICTED,
  CampaignStatusBadge,
  LoadError,
  PageHeader,
  TAP,
  firstPage,
  nextPage,
  prevPage,
  useActiveOrg,
  type CursorState,
} from './shared';
import type { OrgCampaignRow } from './types';

const PAYOUT = {
  CPM: 'cpm',
  FIXED_PER_POST: 'per_post',
  RETAINER: 'retainer',
  REWARD_POOL: 'pool',
} as const;

/** Quick filters; the select below offers every state. */
const QUICK: { label: string; status: CampaignStatus | '' }[] = [
  { label: 'All', status: '' },
  { label: 'Drafts', status: 'DRAFT' },
  { label: 'In review', status: 'PENDING_REVIEW' },
  { label: 'Active', status: 'ACTIVE' },
];

export function linkButton(variant: 'primary' | 'secondary' = 'primary') {
  return variant === 'primary'
    ? `${TAP} inline-flex items-center justify-center gap-2 rounded-control bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-hover`
    : `${TAP} inline-flex items-center justify-center gap-2 rounded-control border border-line-control bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-muted`;
}

/** /brand/campaigns: the active organization's campaigns, drafts included. */
export function CampaignListScreen() {
  const org = useActiveOrg();
  const router = useRouter();
  const params = useSearchParams();
  const raw = params.get('status') ?? '';
  const status = (CAMPAIGN_STATUSES as readonly string[]).includes(raw)
    ? (raw as CampaignStatus)
    : '';
  const [page, setPage] = useState<CursorState>(firstPage);
  const selectId = useId();

  const list = useQuery({
    queryKey: ['org-campaigns', org.orgId, status, page.cursor],
    enabled: !!org.orgId,
    queryFn: () => {
      const qs = new URLSearchParams({ limit: '20' });
      if (status) qs.set('status', status);
      if (page.cursor) qs.set('cursor', page.cursor);
      return apiWithMeta<OrgCampaignRow[]>(`/organizations/${org.orgId}/campaigns?${qs}`);
    },
  });

  const setStatus = (s: string) => {
    setPage(firstPage);
    router.replace(s ? `/brand/campaigns?status=${s}` : '/brand/campaigns', { scroll: false });
  };

  const canCreate = org.can('campaign:create');
  const header = (
    <PageHeader
      title="Campaigns"
      description="Drafts, campaigns in review and live campaigns for this organization."
      actions={
        canCreate ? (
          <Link href="/brand/campaigns/new" className={linkButton()}>
            <Plus className="size-4" aria-hidden /> Create campaign
          </Link>
        ) : null
      }
    />
  );

  if (org.loading) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <ListSkeleton />
      </div>
    );
  }
  if (org.error) return <LoadError what="your organization" error={org.error} />;
  if (!org.orgId) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Campaigns" />
        <EmptyState
          title="No organization selected"
          description="Switch to a brand organization from the top bar to see its campaigns."
          action={
            <Link href="/brand/organizations" className={linkButton('secondary')}>
              Go to organizations
            </Link>
          }
        />
      </div>
    );
  }

  const rows = list.data?.data ?? [];
  const nextCursor = list.data?.meta?.pagination?.nextCursor ?? null;

  return (
    <div className="flex flex-col gap-6">
      {header}
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div role="group" aria-label="Quick status filters" className="flex flex-wrap gap-2">
          {QUICK.map((q) => (
            <button
              key={q.label}
              type="button"
              aria-pressed={status === q.status}
              onClick={() => setStatus(q.status)}
              className={`${TAP} min-w-11 rounded-control border px-3 text-sm font-medium ${
                status === q.status
                  ? 'border-primary bg-surface-muted text-fg'
                  : 'border-line-control bg-surface text-fg-secondary hover:bg-surface-muted'
              }`}
            >
              {q.label}
            </button>
          ))}
        </div>
        <div className="flex w-full flex-col gap-1.5 md:w-64">
          <Label htmlFor={selectId}>Status</Label>
          <Select
            id={selectId}
            className={TAP}
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All statuses</option>
            {CAMPAIGN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {list.isLoading ? (
        <ListSkeleton />
      ) : list.error ? (
        <LoadError what="campaigns" error={list.error} onRetry={() => list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={status ? `No ${STATUS_LABEL[status].toLowerCase()} campaigns` : 'No campaigns yet'}
          description={
            status
              ? 'Try another status, or clear the filter.'
              : 'Create your first campaign. Drafts save automatically while you build.'
          }
          action={
            canCreate && !status ? (
              <Link href="/brand/campaigns/new" className={linkButton()}>
                <Plus className="size-4" aria-hidden /> Create campaign
              </Link>
            ) : status ? (
              <button
                type="button"
                className={linkButton('secondary')}
                onClick={() => setStatus('')}
              >
                Show all campaigns
              </button>
            ) : null
          }
        />
      ) : (
        <>
          {rows.some((r) => r.budgetRestricted) && (
            <p className="text-sm text-fg-secondary">
              Budgets marked “Restricted” are hidden for your role. {BUDGET_RESTRICTED}
            </p>
          )}
          <ul className="flex flex-col gap-3" aria-label="Campaigns">
            {rows.map((c) => (
              <li key={c.id}>
                <CampaignRowCard c={c} />
              </li>
            ))}
          </ul>
          <CursorPagination
            label="Campaign pages"
            hasPrevious={page.stack.length > 0}
            hasNext={!!nextCursor}
            onPrevious={() => setPage(prevPage(page))}
            onNext={() => nextCursor && setPage(nextPage(page, nextCursor))}
          />
        </>
      )}
    </div>
  );
}

function CampaignRowCard({ c }: { c: OrgCampaignRow }) {
  const budget = money(c.requestedRewardBudgetMinor);
  const editable = c.status === 'DRAFT' || c.status === 'REJECTED';
  return (
    <article className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold break-words text-fg">
          <Link
            href={`/brand/campaigns/${c.id}`}
            className="underline-offset-4 hover:underline focus-visible:underline"
          >
            {c.title}
          </Link>
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <CampaignStatusBadge status={c.status} />
          {c.rewardModel && <PayoutBadge model={PAYOUT[c.rewardModel]} />}
          <span className="text-xs text-fg-secondary">{VISIBILITY_LABEL[c.visibility]}</span>
        </div>
        <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-sm min-[480px]:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs text-fg-muted">Requested budget</dt>
            {c.budgetRestricted ? (
              <dd className="text-fg-secondary">
                Restricted<span className="sr-only">. {BUDGET_RESTRICTED}</span>
              </dd>
            ) : (
              <dd className="tabular text-fg">{budget ?? 'Not set'}</dd>
            )}
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Active creators</dt>
            <dd className="tabular text-fg">{c.activeMembers.toLocaleString('en-IN')}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Starts</dt>
            <dd className="text-fg">{whenIst(c.startsAt) ?? 'Not set'}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">Last updated</dt>
            <dd className="text-fg">{whenIst(c.updatedAt)}</dd>
          </div>
        </dl>
        {c.brandName && <p className="mt-2 text-xs text-fg-secondary">Brand: {c.brandName}</p>}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        {editable && (
          <Link href={`/brand/campaigns/${c.id}/edit`} className={linkButton('secondary')}>
            Continue editing<span className="sr-only">: {c.title}</span>
          </Link>
        )}
      </div>
    </article>
  );
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <span className="sr-only">Loading campaigns</span>
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-28 w-full" />
      ))}
    </div>
  );
}
