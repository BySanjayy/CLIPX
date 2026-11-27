'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Button, DataTable, EmptyState, Skeleton, type Column } from '@clipx/ui';
import { api } from '@/lib/api';
import { LoadError, PageHeader, TAP, count, when } from '../brand/common';
import {
  AgencyGate,
  DelegationNotice,
  type AgencyContext,
  type AgencyReportRow,
  type AgencyReportsDto,
} from './shared';

export function AgencyReports() {
  return <AgencyGate title="Client reports">{(a) => <Reports a={a} />}</AgencyGate>;
}

const columns: Column<AgencyReportRow>[] = [
  {
    key: 'client',
    header: 'Client',
    cell: (r) => (
      <Link
        href={`/agency/clients/${r.relationshipId}`}
        className="font-medium break-words text-fg underline-offset-4 hover:underline"
      >
        {r.client.name}
      </Link>
    ),
  },
  {
    key: 'since',
    header: 'Client since',
    cell: (r) => <span className="text-xs">{r.since ? when(r.since) : 'Not recorded'}</span>,
  },
  { key: 'campaigns', header: 'Campaigns', cell: (r) => count(r.campaigns.total) },
  { key: 'active', header: 'Active', cell: (r) => count(r.campaigns.byStatus.ACTIVE ?? 0) },
  { key: 'pending', header: 'Pending applications', cell: (r) => count(r.pendingApplications) },
  { key: 'creators', header: 'Active creators', cell: (r) => count(r.activeCreators) },
  {
    key: 'views',
    header: 'Tracked views',
    cell: () => <span className="text-fg-muted">Not available yet</span>,
  },
];

function Reports({ a }: { a: AgencyContext }) {
  const reports = useQuery({
    queryKey: ['agency-reports', a.agencyId],
    queryFn: () => api<AgencyReportsDto>(`/agencies/${a.agencyId}/reports`),
    enabled: a.delegating,
  });
  const d = reports.data;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Client reports"
        description="One row per active client with live campaign and creator counts. Views, spend and rewards arrive with content tracking and payments."
        actions={
          d && d.clients.length > 0 ? (
            <Button
              variant="secondary"
              className={`${TAP} print:hidden`}
              onClick={() => window.print()}
            >
              Print report
            </Button>
          ) : undefined
        }
      />
      {!a.delegating && <DelegationNotice />}
      {reports.isLoading && <Skeleton className="h-40" />}
      {reports.error && (
        <LoadError
          what="client reports"
          error={reports.error}
          onRetry={() => void reports.refetch()}
        />
      )}
      {d && d.clients.length === 0 && (
        <EmptyState
          title="No active clients"
          description="Reports list clients with an active relationship. Invite a brand from the Clients page."
        />
      )}
      {d && d.clients.length > 0 && (
        <>
          <DataTable
            caption={`Client report generated ${when(d.generatedAt)}`}
            columns={columns}
            rows={d.clients}
            rowKey={(r) => r.relationshipId}
          />
          <p className="text-xs text-fg-muted">Generated {when(d.generatedAt)}.</p>
        </>
      )}
    </div>
  );
}
