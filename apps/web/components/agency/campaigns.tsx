'use client';

import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import type { AgencyRelationshipDto } from '@clipx/contracts';
import { CursorPagination, EmptyState, Label, Select, Skeleton } from '@clipx/ui';
import { api, apiWithMeta } from '@/lib/api';
import {
  LoadError,
  PageHeader,
  firstPage,
  nextPage,
  prevPage,
  type CursorState,
} from '../brand/common';
import {
  AgencyGate,
  CampaignTable,
  DelegationNotice,
  type AgencyCampaignDto,
  type AgencyContext,
} from './shared';

export function AgencyCampaigns() {
  return <AgencyGate title="Client campaigns">{(a) => <Campaigns a={a} />}</AgencyGate>;
}

function Campaigns({ a }: { a: AgencyContext }) {
  const clientSelectId = useId();
  const [clientId, setClientId] = useState('');
  const [page, setPage] = useState<CursorState>(firstPage);
  const clients = useQuery({
    queryKey: ['agency-clients', a.agencyId, 'active', 'all'],
    queryFn: () =>
      api<AgencyRelationshipDto[]>(`/agencies/${a.agencyId}/clients?status=active&limit=100`),
  });
  const campaigns = useQuery({
    queryKey: ['agency-campaigns', a.agencyId, clientId || null, page.cursor],
    queryFn: () =>
      apiWithMeta<AgencyCampaignDto[]>(
        `/agencies/${a.agencyId}/campaigns?limit=20${
          clientId ? `&clientOrganizationId=${clientId}` : ''
        }${page.cursor ? `&cursor=${page.cursor}` : ''}`,
      ),
    enabled: a.delegating,
  });
  const nextCursor = campaigns.data?.meta?.pagination?.nextCursor ?? null;
  const noClients = clients.data?.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Client campaigns"
        description="Campaigns of your active clients. Open one to edit it or review its applications."
      />
      {!a.delegating ? (
        <DelegationNotice />
      ) : (
        <>
          {!!clients.data?.length && (
            <div className="flex max-w-xs flex-col gap-1.5">
              <Label htmlFor={clientSelectId}>Client</Label>
              <Select
                id={clientSelectId}
                className="h-11"
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value);
                  setPage(firstPage);
                }}
              >
                <option value="">All active clients</option>
                {clients.data.map((c) => (
                  <option key={c.id} value={c.client.id}>
                    {c.client.name}
                  </option>
                ))}
              </Select>
            </div>
          )}
          {campaigns.isLoading && <Skeleton className="h-40" />}
          {campaigns.error && (
            <LoadError
              what="client campaigns"
              error={campaigns.error}
              onRetry={() => void campaigns.refetch()}
            />
          )}
          {campaigns.data && campaigns.data.data.length === 0 && noClients ? (
            <EmptyState
              title="No active clients"
              description="Invite a brand from the Clients page. Its campaigns appear here once it accepts."
            />
          ) : (
            campaigns.data && <CampaignTable rows={campaigns.data.data} />
          )}
          {(page.stack.length > 0 || nextCursor) && (
            <CursorPagination
              label="Campaign pages"
              hasPrevious={page.stack.length > 0}
              hasNext={!!nextCursor}
              onPrevious={() => setPage(prevPage)}
              onNext={() => nextCursor && setPage((p) => nextPage(p, nextCursor))}
            />
          )}
        </>
      )}
    </div>
  );
}
