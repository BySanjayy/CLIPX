'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { AgencyRelationshipDto } from '@clipx/contracts';
import { Card, Skeleton, StatTile } from '@clipx/ui';
import { api, apiWithMeta } from '@/lib/api';
import { LoadError, PageHeader, StatGroup, availabilityNote, count, when } from '../brand/common';
import {
  AGENCY_UNAVAILABLE,
  AgencyGate,
  Breakdown,
  DelegationNotice,
  type AgencyAnalyticsDto,
  type AgencyContext,
} from './shared';

function useAgencyAnalytics(a: AgencyContext) {
  return useQuery({
    queryKey: ['agency-analytics', a.agencyId],
    queryFn: () => api<AgencyAnalyticsDto>(`/agencies/${a.agencyId}/analytics`),
    enabled: a.delegating,
  });
}

const LINKS = [
  { href: '/agency/clients', title: 'Clients', text: 'Invite brands and see who you work with.' },
  {
    href: '/agency/campaigns',
    title: 'Campaigns',
    text: 'Campaigns of your active clients, in one list.',
  },
  { href: '/agency/analytics', title: 'Analytics', text: 'Counts across all client campaigns.' },
  { href: '/agency/reports', title: 'Reports', text: 'One row per client, ready to print.' },
];

function UnavailableTiles({ data }: { data: AgencyAnalyticsDto | undefined }) {
  return (
    <StatGroup title="Performance and money">
      {AGENCY_UNAVAILABLE.map(([key, label]) => {
        // Null until tracking and payments exist; never shown as zero.
        const v = data?.metrics[key];
        return (
          <StatTile
            key={key}
            label={label}
            value={typeof v === 'number' ? count(v) : null}
            note={availabilityNote(data?.availability[key])}
          />
        );
      })}
    </StatGroup>
  );
}

export function AgencyOverview() {
  return <AgencyGate title="Agency overview">{(a) => <Overview a={a} />}</AgencyGate>;
}

function Overview({ a }: { a: AgencyContext }) {
  const analytics = useAgencyAnalytics(a);
  const invited = useQuery({
    queryKey: ['agency-clients', a.agencyId, 'invited', 'count'],
    queryFn: () =>
      apiWithMeta<AgencyRelationshipDto[]>(
        `/agencies/${a.agencyId}/clients?status=invited&limit=100`,
      ),
  });
  const d = analytics.data;
  const pendingInvites = invited.data
    ? `${count(invited.data.data.length)}${invited.data.meta?.pagination?.nextCursor ? '+' : ''}`
    : null;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Agency overview"
        description={
          a.orgName
            ? `How ${a.orgName} is doing across its clients. Money and view figures appear once tracking and payments are live.`
            : undefined
        }
      />
      {!a.delegating && <DelegationNotice />}

      <StatGroup title="Clients and campaigns">
        <StatTile
          label="Pending client invitations"
          value={invited.isLoading ? <Skeleton className="h-7 w-12" /> : pendingInvites}
          note={invited.error ? 'Could not load' : 'Waiting for the brand to accept'}
        />
        {a.delegating && (
          <>
            <StatTile
              label="Active clients"
              value={d ? count(d.activeClients) : <Skeleton className="h-7 w-12" />}
            />
            <StatTile
              label="Client campaigns"
              value={d ? count(d.campaigns.total) : <Skeleton className="h-7 w-12" />}
            />
            <StatTile
              label="Active campaigns"
              value={
                d ? count(d.campaigns.byStatus.ACTIVE ?? 0) : <Skeleton className="h-7 w-12" />
              }
            />
            <StatTile
              label="Pending applications"
              value={
                d ? count(d.applications.byStatus.PENDING ?? 0) : <Skeleton className="h-7 w-12" />
              }
            />
            <StatTile
              label="Active creators"
              value={d ? count(d.creators.active) : <Skeleton className="h-7 w-12" />}
            />
          </>
        )}
      </StatGroup>
      {analytics.error && (
        <LoadError
          what="agency analytics"
          error={analytics.error}
          onRetry={() => void analytics.refetch()}
        />
      )}
      {a.delegating && <UnavailableTiles data={d} />}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-fg">Go to</h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                className="flex h-full min-h-11 flex-col gap-1 rounded-card border border-line bg-surface p-4 hover:bg-surface-muted"
              >
                <span className="font-semibold text-fg">{l.title}</span>
                <span className="text-sm text-fg-secondary">{l.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function AgencyAnalytics() {
  return <AgencyGate title="Analytics">{(a) => <Analytics a={a} />}</AgencyGate>;
}

function Analytics({ a }: { a: AgencyContext }) {
  const analytics = useAgencyAnalytics(a);
  const d = analytics.data;
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Analytics"
        description="Counts across the campaigns of every active client. Ended or pending relationships are not included."
      />
      {!a.delegating && <DelegationNotice />}
      {analytics.isLoading && <Skeleton className="h-64" />}
      {analytics.error && (
        <LoadError
          what="agency analytics"
          error={analytics.error}
          onRetry={() => void analytics.refetch()}
        />
      )}
      {d && (
        <>
          <StatGroup title="Totals">
            <StatTile label="Active clients" value={count(d.activeClients)} />
            <StatTile label="Campaigns" value={count(d.campaigns.total)} />
            <StatTile label="Active creators" value={count(d.creators.active)} />
            <StatTile
              label="Creators ever joined"
              value={count(d.creators.everJoined)}
              note="Includes creators who later left"
            />
            <StatTile label="Applications" value={count(d.applications.total)} />
            <StatTile label="Bookmarks" value={count(d.bookmarks.total)} />
          </StatGroup>
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="flex flex-col gap-4">
              <h2 className="text-lg font-semibold text-fg">Campaigns</h2>
              <Breakdown title="By status" values={d.campaigns.byStatus} />
              <Breakdown title="By content type" values={d.campaigns.byContentType} />
              <Breakdown title="By reward model" values={d.campaigns.byRewardModel} />
              <Breakdown title="By visibility" values={d.campaigns.byVisibility} />
            </Card>
            <Card className="flex flex-col gap-4">
              <h2 className="text-lg font-semibold text-fg">Creators and applications</h2>
              <Breakdown title="Memberships" values={d.memberships} />
              <Breakdown title="Applications by status" values={d.applications.byStatus} />
            </Card>
          </div>
          <UnavailableTiles data={d} />
          <p className="text-xs text-fg-muted">
            Counts loaded {when(new Date(analytics.dataUpdatedAt).toISOString())}.
          </p>
        </>
      )}
    </div>
  );
}
