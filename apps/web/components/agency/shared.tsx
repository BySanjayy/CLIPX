'use client';

import Link from 'next/link';
import { Alert, DataTable, Skeleton, type Column } from '@clipx/ui';
import {
  CampaignStatusBadge,
  NoOrganization,
  PageHeader,
  count,
  human,
  useActiveOrg,
  when,
} from '../brand/common';

/** GET /agencies/:id/analytics (non-financial aggregates across ACTIVE clients). */
export interface AgencyAnalyticsDto {
  agencyOrganizationId: string;
  activeClients: number;
  campaigns: {
    total: number;
    byStatus: Record<string, number>;
    byContentType: Record<string, number>;
    byRewardModel: Record<string, number>;
    byVisibility: Record<string, number>;
  };
  creators: { active: number; everJoined: number };
  memberships: Record<string, number>;
  applications: { total: number; byStatus: Record<string, number> };
  bookmarks: { total: number };
  metrics: Record<string, number | string | null>;
  availability: Record<string, string>;
}

/** GET /agencies/:id/reports (client-level, non-financial). */
export interface AgencyReportRow {
  relationshipId: string;
  client: { id: string; name: string; slug: string };
  since: string | null;
  campaigns: { total: number; byStatus: Record<string, number> };
  activeCreators: number;
  pendingApplications: number;
  metrics: Record<string, number | string | null>;
}
export interface AgencyReportsDto {
  agencyOrganizationId: string;
  generatedAt: string;
  clients: AgencyReportRow[];
  availability: Record<string, string>;
}

/** GET /agencies/:id/campaigns item (summary only: no budgets or reward amounts). */
export interface AgencyCampaignDto {
  id: string;
  organization: { id: string; name: string; slug: string };
  brand: { id: string; name: string } | null;
  title: string;
  slug: string;
  status: string;
  visibility: string;
  contentType: string | null;
  rewardModel: string | null;
  startsAt: string | null;
  endsAt: string | null;
  submissionDeadlineAt: string | null;
  createdAt: string;
}

/** Analytics values that need tracking or ledger data (null until then). */
export const AGENCY_UNAVAILABLE: [key: string, label: string][] = [
  ['totalTrackedViews', 'Tracked views'],
  ['eligibleVerifiedViews', 'Eligible verified views'],
  ['effectiveCpm', 'Effective cost per 1,000 views'],
  ['totalSubmissions', 'Submissions'],
  ['approvedSubmissions', 'Approved submissions'],
  ['rejectedSubmissions', 'Rejected submissions'],
  ['committedRewards', 'Committed rewards'],
  ['settledRewards', 'Settled rewards'],
  ['spend', 'Spend'],
];

export type AgencyContext = ReturnType<typeof useActiveOrg> & {
  agencyId: string;
  /** Agency owners and managers receive delegated access to clients (D-031). */
  delegating: boolean;
};

/** Renders children only inside an agency workspace; otherwise a helpful empty state. */
export function AgencyGate({
  title,
  children,
}: {
  title: string;
  children: (a: AgencyContext) => React.ReactNode;
}) {
  const org = useActiveOrg();
  if (org.loading) return <Skeleton className="h-64" />;
  if (!org.orgId || org.orgType !== 'agency')
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={title} />
        <NoOrganization area="agency" />
      </div>
    );
  return (
    <>
      {children({
        ...org,
        agencyId: org.orgId,
        delegating: org.role === 'agency_owner' || org.role === 'agency_manager',
      })}
    </>
  );
}

export function DelegationNotice() {
  return (
    <Alert tone="info">
      Client campaigns, analytics and reports are visible to agency owners and managers. Your role
      can see the client list, the team and settings.
    </Alert>
  );
}

/** Non-zero counts of a breakdown as a definition list; "None yet" when everything is zero. */
export function Breakdown({
  title,
  values,
  label = human,
}: {
  title: string;
  values: Record<string, number>;
  label?: (key: string) => string;
}) {
  const rows = Object.entries(values).filter(([, n]) => n > 0);
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-fg">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted">None yet</p>
      ) : (
        <dl className="flex flex-col">
          {rows.map(([k, n]) => (
            <div
              key={k}
              className="flex items-center justify-between gap-3 border-b border-line py-1.5 text-sm"
            >
              <dt className="text-fg-secondary">{k === 'NOT_SET' ? 'Not set' : label(k)}</dt>
              <dd className="tabular font-semibold text-fg">{count(n)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

const dateOrDash = (iso: string | null) => (iso ? when(iso) : 'Not set');

/** Client campaigns as a table (scrolls inside its own box on narrow screens). */
export function CampaignTable({
  rows,
  showClient = true,
}: {
  rows: AgencyCampaignDto[];
  showClient?: boolean;
}) {
  const columns: Column<AgencyCampaignDto>[] = [
    {
      key: 'title',
      header: 'Campaign',
      cell: (c) => (
        <Link
          href={`/brand/campaigns/${c.id}`}
          className="font-medium break-words text-fg underline-offset-4 hover:underline"
        >
          {c.title}
        </Link>
      ),
    },
    ...(showClient
      ? [
          {
            key: 'client',
            header: 'Client',
            cell: (c: AgencyCampaignDto) => (
              <span className="break-words">
                {c.organization.name}
                {c.brand ? (
                  <span className="block text-xs text-fg-muted">{c.brand.name}</span>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
    { key: 'status', header: 'Status', cell: (c) => <CampaignStatusBadge status={c.status} /> },
    {
      key: 'type',
      header: 'Type',
      cell: (c) => (
        <span className="text-fg-secondary">
          {c.contentType ? human(c.contentType) : 'Not set'}
          <span className="block text-xs">
            {c.rewardModel ? human(c.rewardModel) : 'Reward model not set'} · {human(c.visibility)}
          </span>
        </span>
      ),
    },
    {
      key: 'dates',
      header: 'Dates',
      cell: (c) => (
        <span className="text-xs text-fg-secondary">
          Starts: {dateOrDash(c.startsAt)}
          <span className="block">Ends: {dateOrDash(c.endsAt)}</span>
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (c) => (
        <Link
          href={`/brand/campaigns/${c.id}/applications`}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-ink underline-offset-4 hover:underline"
          aria-label={`Applications for ${c.title}`}
        >
          Applications
        </Link>
      ),
    },
  ];
  return (
    <DataTable
      caption="Client campaigns"
      columns={columns}
      rows={rows}
      rowKey={(c) => c.id}
      empty="No campaigns for active clients yet."
    />
  );
}
