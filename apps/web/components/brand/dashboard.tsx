'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { CAMPAIGN_STATUSES, type BrandDto } from '@clipx/contracts';
import { Alert, Card, EmptyState, Label, Select, Skeleton, StatTile } from '@clipx/ui';
import { formatInr, parsePaise } from '@clipx/utilities/money';
import { api } from '@/lib/api';
import {
  CampaignStatusBadge,
  LoadError,
  NoOrganization,
  PageHeader,
  StatGroup,
  TAP,
  availabilityNote,
  count,
  useActiveOrg,
  when,
} from './common';

type MetricValue = number | string | null;

interface DeadlineDto {
  campaignId: string;
  organizationId: string;
  title: string;
  status: string;
  kind: 'starts' | 'submission_deadline' | 'review_deadline' | 'ends';
  at: string;
}

/** GET /organizations/:id/dashboard (MS §14, non-financial values only in Phase 2). */
export interface OrgDashboardDto {
  organizationId: string;
  brandId: string | null;
  metrics: Record<string, MetricValue> & {
    totalCampaigns: number;
    activeCampaigns: number;
    completedCampaigns: number;
    pendingApplications: number;
    activeCreators: number;
  };
  campaignsByStatus: Record<string, number>;
  upcomingDeadlines: DeadlineDto[];
  availability: Record<string, string>;
}

const MONEY_KEYS = new Set([
  'totalFundedRewardBudget',
  'unallocatedCampaignFunds',
  'committedRewards',
  'settledRewards',
  'remainingBudget',
  'platformFees',
  'effectiveCpm',
]);

/** MS §14 widgets that need tracking, ledger or real funding (null from the API until then). */
const UNAVAILABLE_GROUPS: { title: string; items: [key: string, label: string][] }[] = [
  {
    title: 'Budget and spend',
    items: [
      ['totalFundedRewardBudget', 'Funded reward budget'],
      ['unallocatedCampaignFunds', 'Unallocated campaign funds'],
      ['committedRewards', 'Committed rewards'],
      ['settledRewards', 'Settled rewards'],
      ['remainingBudget', 'Remaining budget'],
      ['platformFees', 'Platform fees'],
    ],
  },
  {
    title: 'Views and performance',
    items: [
      ['totalTrackedViews', 'Tracked views'],
      ['eligibleVerifiedViews', 'Eligible verified views'],
      ['effectiveCpm', 'Effective cost per 1,000 views'],
    ],
  },
  {
    title: 'Submissions and quality',
    items: [
      ['pendingSubmissions', 'Pending submissions'],
      ['approvedSubmissions', 'Approved submissions'],
      ['rejectedSubmissions', 'Rejected submissions'],
      ['fraudAlerts', 'Fraud alerts'],
    ],
  },
];

const UNAVAILABLE_SECTIONS: [key: string, label: string][] = [
  ['campaignPerformance', 'Campaign performance charts'],
  ['recentSubmissions', 'Recent submissions queue'],
  ['creatorPerformance', 'Creator performance table'],
  ['budgetUtilization', 'Budget utilisation'],
  ['lowBudgetAlerts', 'Low-budget alerts'],
  ['recentPaymentActivity', 'Recent payment activity'],
];

const DEADLINE_LABEL: Record<DeadlineDto['kind'], string> = {
  starts: 'Starts',
  submission_deadline: 'Submission deadline',
  review_deadline: 'Review deadline',
  ends: 'Ends',
};

/** Renders a real API value; anything missing stays "Not available yet" (never 0). */
function metricValue(key: string, v: MetricValue | undefined): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return count(v);
  if (MONEY_KEYS.has(key)) {
    try {
      return formatInr(parsePaise(v));
    } catch {
      return null;
    }
  }
  return null;
}

/** D-035: the dashboard (GET /organizations/:id/dashboard) needs analytics:read. */
export const DASHBOARD_RESTRICTED =
  'Dashboard figures are visible to organization owners, admins and analysts.';

const linkCls = `${TAP} inline-flex items-center rounded-control border border-line-control bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-muted`;

export function BrandDashboard() {
  const org = useActiveOrg();
  const brandSelectId = useId();
  const [brandId, setBrandId] = useState('');
  const canAnalytics = org.can('analytics:read');
  const brands = useQuery({
    queryKey: ['org-brands', org.orgId, false],
    queryFn: () => api<BrandDto[]>(`/organizations/${org.orgId}/brands`),
    enabled: !!org.orgId && canAnalytics,
  });
  const dashboard = useQuery({
    queryKey: ['org-dashboard', org.orgId, brandId],
    queryFn: () =>
      api<OrgDashboardDto>(
        `/organizations/${org.orgId}/dashboard${brandId ? `?brandId=${brandId}` : ''}`,
      ),
    enabled: !!org.orgId && canAnalytics,
  });

  if (org.loading) return <Skeleton className="h-64" />;
  if (!org.orgId)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Brand dashboard" />
        <NoOrganization area="brand" />
      </div>
    );

  const agencyNote = org.orgType === 'agency' && (
    <Alert tone="info">
      This is an agency workspace. Client work lives in the{' '}
      <Link href="/agency" className="font-semibold text-primary-ink underline">
        agency area
      </Link>
      .
    </Alert>
  );

  if (!canAnalytics) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader
          title="Brand dashboard"
          description={
            org.orgName ? `Workspace for ${org.orgName}.` : 'Workspace for your organization.'
          }
          actions={
            <Link href="/brand/campaigns" className={linkCls}>
              View campaigns
            </Link>
          }
        />
        {agencyNote}
        <Card className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-fg">Dashboard not available for your role</h2>
          <p className="text-sm text-fg-secondary">
            {DASHBOARD_RESTRICTED} You can still open this organization&apos;s campaigns, see their
            details and work on the tasks your role allows.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/brand/campaigns" className={linkCls}>
              Go to campaigns
            </Link>
            <Link href="/brand/organizations" className={linkCls}>
              Organizations and roles
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const d = dashboard.data;
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Brand dashboard"
        description={
          org.orgName
            ? `Campaign activity for ${org.orgName}. Money and view figures appear once tracking and payments are live.`
            : 'Campaign activity for your organization.'
        }
        actions={
          <Link href="/brand/campaigns" className={linkCls}>
            View campaigns
          </Link>
        }
      />
      {agencyNote}
      {(brands.data?.length ?? 0) > 1 && (
        <div className="flex max-w-xs flex-col gap-1.5">
          <Label htmlFor={brandSelectId}>Brand</Label>
          <Select
            id={brandSelectId}
            className="h-11"
            value={brandId}
            onChange={(e) => setBrandId(e.target.value)}
          >
            <option value="">All brands</option>
            {brands.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </div>
      )}

      {dashboard.isLoading && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
          <span className="sr-only">Loading dashboard</span>
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      )}
      {dashboard.error && (
        <LoadError
          what="the dashboard"
          error={dashboard.error}
          onRetry={() => void dashboard.refetch()}
        />
      )}

      {d && (
        <>
          <StatGroup title="Campaigns and creators">
            <StatTile label="Total campaigns" value={count(d.metrics.totalCampaigns)} />
            <StatTile label="Active campaigns" value={count(d.metrics.activeCampaigns)} />
            <StatTile label="Completed campaigns" value={count(d.metrics.completedCampaigns)} />
            <StatTile
              label="Pending applications"
              value={count(d.metrics.pendingApplications)}
              note="Review them from each campaign's Applications page"
            />
            <StatTile
              label="Active creators"
              value={count(d.metrics.activeCreators)}
              note="Distinct creators with an active membership"
            />
          </StatGroup>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold text-fg">Campaigns by status</h2>
              {d.metrics.totalCampaigns === 0 ? (
                <p className="text-sm text-fg-secondary">
                  No campaigns yet.{' '}
                  <Link
                    href="/brand/campaigns/new"
                    className="font-semibold text-primary-ink underline"
                  >
                    Create your first campaign
                  </Link>
                  .
                </p>
              ) : (
                <dl className="grid grid-cols-1 gap-x-6 gap-y-2 min-[420px]:grid-cols-2">
                  {CAMPAIGN_STATUSES.filter((s) => (d.campaignsByStatus[s] ?? 0) > 0).map((s) => (
                    <div
                      key={s}
                      className="flex items-center justify-between gap-2 border-b border-line py-1.5"
                    >
                      <dt>
                        <CampaignStatusBadge status={s} />
                      </dt>
                      <dd className="tabular text-sm font-semibold text-fg">
                        {count(d.campaignsByStatus[s] ?? 0)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </Card>

            <Card className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold text-fg">Upcoming deadlines</h2>
              {d.upcomingDeadlines.length === 0 ? (
                <p className="text-sm text-fg-secondary">
                  No scheduled or live campaign has an upcoming date.
                </p>
              ) : (
                <ul className="flex flex-col divide-y divide-line">
                  {d.upcomingDeadlines.map((dl) => (
                    <li
                      key={`${dl.campaignId}-${dl.kind}`}
                      className="flex flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                    >
                      <div className="min-w-0">
                        <Link
                          href={`/brand/campaigns/${dl.campaignId}`}
                          className="font-medium break-words text-fg underline-offset-4 hover:underline"
                        >
                          {dl.title}
                        </Link>
                        <p className="text-xs text-fg-secondary">
                          {DEADLINE_LABEL[dl.kind]}: {when(dl.at)}
                        </p>
                      </div>
                      <CampaignStatusBadge status={dl.status} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          {UNAVAILABLE_GROUPS.map((g) => (
            <StatGroup key={g.title} title={g.title}>
              {g.items.map(([key, label]) => (
                <StatTile
                  key={key}
                  label={label}
                  value={metricValue(key, d.metrics[key])}
                  note={availabilityNote(d.availability[key])}
                />
              ))}
            </StatGroup>
          ))}

          <Card className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold text-fg">Reports that need tracking data</h2>
            <p className="text-sm text-fg-secondary">
              These parts of the dashboard depend on content tracking and payments, which are not
              live yet. We show nothing rather than estimates.
            </p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {UNAVAILABLE_SECTIONS.map(([key, label]) => (
                <li
                  key={key}
                  className="flex flex-col rounded-control border border-line px-3 py-2 text-sm"
                >
                  <span className="font-medium text-fg">{label}</span>
                  <span className="text-fg-muted">
                    Not available yet · {availabilityNote(d.availability[key])}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
      {!d && !dashboard.isLoading && !dashboard.error && <EmptyState title="Nothing to show yet" />}
    </div>
  );
}
