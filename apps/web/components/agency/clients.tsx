'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import {
  AGENCY_CLIENT_STATUSES,
  type AgencyClientStatus,
  type AgencyRelationshipDto,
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
  Select,
  Skeleton,
  StatTile,
  useToast,
} from '@clipx/ui';
import { api, apiWithMeta, idempotencyKey } from '@/lib/api';
import {
  LoadError,
  PageHeader,
  RelationshipStatusBadge,
  StatGroup,
  TAP,
  count,
  errText,
  firstPage,
  nextPage,
  prevPage,
  when,
  type CursorState,
} from '../brand/common';
import {
  AgencyGate,
  CampaignTable,
  DelegationNotice,
  type AgencyCampaignDto,
  type AgencyContext,
  type AgencyReportsDto,
} from './shared';

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const STATUS_LABEL: Record<AgencyClientStatus, string> = {
  invited: 'Invitation pending',
  active: 'Active',
  declined: 'Declined',
  ended: 'Ended',
};

export function AgencyClients() {
  return <AgencyGate title="Clients">{(a) => <Clients a={a} />}</AgencyGate>;
}

/** Invite a client by organization URL name (POST /agencies/:id/client-invitations). */
function InviteClient({ agencyId, initialSlug = '' }: { agencyId: string; initialSlug?: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [slug, setSlug] = useState(initialSlug);
  const [error, setError] = useState<string | undefined>();
  const keyRef = useRef<string | null>(null);
  const invite = useMutation({
    mutationFn: () => {
      keyRef.current ??= idempotencyKey();
      return api<AgencyRelationshipDto>(`/agencies/${agencyId}/client-invitations`, {
        method: 'POST',
        body: { clientOrganizationSlug: slug.trim().toLowerCase() },
        headers: { 'Idempotency-Key': keyRef.current },
      });
    },
    onSuccess: (rel) => {
      keyRef.current = null;
      setSlug('');
      toast(
        `Invitation to ${rel.client.name} is pending. You can work on their campaigns once an owner or admin accepts.`,
        'success',
      );
      void qc.invalidateQueries({ queryKey: ['agency-clients', agencyId] });
      void qc.invalidateQueries({ queryKey: ['agency-relationship', rel.id] });
    },
    onError: (e) => setError(errText(e, 'Could not send the invitation.')),
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-3 sm:flex-row sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        const v = slug.trim().toLowerCase();
        if (!v || v.length > 80 || !SLUG_RE.test(v)) {
          setError('Enter the URL name exactly as the brand shows it, for example spice-co.');
          return;
        }
        setError(undefined);
        invite.mutate();
      }}
    >
      <div className="min-w-0 flex-1">
        <Field
          id="client-slug"
          label="Client organization URL name"
          hint="The brand finds it on its Organizations page."
          error={error}
        >
          {(p) => (
            <Input
              {...p}
              className="h-11"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={80}
              value={slug}
              onChange={(e) => {
                keyRef.current = null;
                setSlug(e.target.value);
              }}
            />
          )}
        </Field>
      </div>
      <Button type="submit" className={TAP} loading={invite.isPending}>
        Send invitation
      </Button>
    </form>
  );
}

function Clients({ a }: { a: AgencyContext }) {
  const filterId = useId();
  const [status, setStatus] = useState<AgencyClientStatus | ''>('');
  const [page, setPage] = useState<CursorState>(firstPage);
  const list = useQuery({
    queryKey: ['agency-clients', a.agencyId, status, page.cursor],
    queryFn: () =>
      apiWithMeta<AgencyRelationshipDto[]>(
        `/agencies/${a.agencyId}/clients?limit=20${status ? `&status=${status}` : ''}${
          page.cursor ? `&cursor=${page.cursor}` : ''
        }`,
      ),
  });
  const rows = list.data?.data ?? [];
  const nextCursor = list.data?.meta?.pagination?.nextCursor ?? null;

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <PageHeader
        title="Clients"
        description="Brands you work for. You can act on a client's campaigns only while the relationship is active."
      />
      {a.can('agency:clients:manage') ? (
        <Card className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-fg">Invite a client</h2>
          <InviteClient agencyId={a.agencyId} />
        </Card>
      ) : (
        <p className="text-sm text-fg-secondary">
          Agency owners and managers can invite new clients.
        </p>
      )}

      <section className="flex flex-col gap-4" aria-labelledby="client-list-heading">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="client-list-heading" className="text-lg font-semibold text-fg">
            All clients
          </h2>
          <div className="flex w-full max-w-xs flex-col gap-1.5">
            <Label htmlFor={filterId}>Status</Label>
            <Select
              id={filterId}
              className="h-11"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as AgencyClientStatus | '');
                setPage(firstPage);
              }}
            >
              <option value="">All statuses</option>
              {AGENCY_CLIENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </div>
        </div>
        {list.isLoading && (
          <div aria-busy="true">
            <span className="sr-only">Loading your clients</span>
            <Skeleton className="h-32" />
          </div>
        )}
        {list.error && (
          <LoadError what="your clients" error={list.error} onRetry={() => void list.refetch()} />
        )}
        {list.data && rows.length === 0 && (
          <EmptyState
            title={status ? `No clients with status "${STATUS_LABEL[status]}"` : 'No clients yet'}
            description="Invite a brand by its URL name. It appears here straight away as a pending invitation."
          />
        )}
        {rows.length > 0 && (
          <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <Link
                    href={`/agency/clients/${r.id}`}
                    className="inline-flex min-h-11 items-center font-semibold break-words text-fg underline-offset-4 hover:underline"
                  >
                    {r.client.name}
                  </Link>
                  <p className="text-xs break-all text-fg-muted">URL name: {r.client.slug}</p>
                  <p className="text-xs text-fg-muted">
                    Invited {when(r.createdAt)}
                    {r.acceptedAt ? ` · accepted ${when(r.acceptedAt)}` : ''}
                    {r.endedAt ? ` · ended ${when(r.endedAt)}` : ''}
                  </p>
                </div>
                <RelationshipStatusBadge status={r.status} />
              </li>
            ))}
          </ul>
        )}
        {(page.stack.length > 0 || nextCursor) && (
          <CursorPagination
            label="Client pages"
            hasPrevious={page.stack.length > 0}
            hasNext={!!nextCursor}
            onPrevious={() => setPage(prevPage)}
            onNext={() => nextCursor && setPage((p) => nextPage(p, nextCursor))}
          />
        )}
      </section>
    </div>
  );
}

export function AgencyClientDetail({ relationshipId }: { relationshipId: string }) {
  return (
    <AgencyGate title="Client">
      {(a) => <ClientDetail a={a} relationshipId={relationshipId} />}
    </AgencyGate>
  );
}

function ClientDetail({ a, relationshipId }: { a: AgencyContext; relationshipId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<CursorState>(firstPage);
  const rel = useQuery({
    queryKey: ['agency-relationship', relationshipId],
    queryFn: () => api<AgencyRelationshipDto>(`/agency-relationships/${relationshipId}`),
  });
  const r = rel.data;
  const isActive = r?.status === 'active';
  const reports = useQuery({
    queryKey: ['agency-reports', a.agencyId],
    queryFn: () => api<AgencyReportsDto>(`/agencies/${a.agencyId}/reports`),
    enabled: a.delegating && isActive,
  });
  const campaigns = useQuery({
    queryKey: ['agency-campaigns', a.agencyId, r?.client.id, page.cursor],
    queryFn: () =>
      apiWithMeta<AgencyCampaignDto[]>(
        `/agencies/${a.agencyId}/campaigns?limit=20&clientOrganizationId=${r!.client.id}${
          page.cursor ? `&cursor=${page.cursor}` : ''
        }`,
      ),
    enabled: a.delegating && isActive && !!r,
  });
  const end = useMutation({
    mutationFn: () =>
      api<AgencyRelationshipDto>(`/agency-relationships/${relationshipId}/end`, {
        method: 'POST',
      }),
    onSuccess: (x) => {
      setConfirmEnd(false);
      toast(`The relationship with ${x.client.name} has ended.`, 'success');
      qc.setQueryData(['agency-relationship', relationshipId], x);
      void qc.invalidateQueries({ queryKey: ['agency-clients', a.agencyId] });
      void qc.invalidateQueries({ queryKey: ['agency-reports', a.agencyId] });
      void qc.invalidateQueries({ queryKey: ['agency-analytics', a.agencyId] });
    },
    onError: (e) => {
      setConfirmEnd(false);
      setError(errText(e, 'Could not end the relationship.'));
    },
  });

  const report = reports.data?.clients.find((c) => c.relationshipId === relationshipId);
  const nextCursor = campaigns.data?.meta?.pagination?.nextCursor ?? null;

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <Breadcrumbs
        items={[
          { label: 'Clients', href: '/agency/clients' },
          { label: r?.client.name ?? 'Client' },
        ]}
      />
      {rel.isLoading && <Skeleton className="h-40" />}
      {rel.error && (
        <LoadError what="this client" error={rel.error} onRetry={() => void rel.refetch()} />
      )}
      {r && (
        <>
          <PageHeader
            title={r.client.name}
            description={`URL name: ${r.client.slug}`}
            actions={<RelationshipStatusBadge status={r.status} />}
          />
          {r.agency.id !== a.agencyId && (
            <Alert tone="warning">
              This relationship belongs to {r.agency.name}, not your current agency workspace.
            </Alert>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
          <Card>
            <h2 className="text-lg font-semibold text-fg">Relationship</h2>
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-fg-muted">Invited</dt>
                <dd className="text-fg">{when(r.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-fg-muted">Accepted</dt>
                <dd className="text-fg">{r.acceptedAt ? when(r.acceptedAt) : 'Not yet'}</dd>
              </div>
              <div>
                <dt className="text-fg-muted">Ended</dt>
                <dd className="text-fg">{r.endedAt ? when(r.endedAt) : 'No'}</dd>
              </div>
            </dl>
            <p className="mt-4 text-sm text-fg-secondary">
              {r.status === 'invited' &&
                'Waiting for an owner or admin of the brand to accept on their Organizations page.'}
              {r.status === 'active' &&
                'Agency owners and managers can work on this client’s campaigns: create, edit and publish them, review applications and see analytics.'}
              {r.status === 'declined' && 'The brand declined. You can invite it again.'}
              {r.status === 'ended' && 'The relationship ended. You can invite the brand again.'}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {isActive && a.can('org:update') && (
                <Button variant="secondary" className={TAP} onClick={() => setConfirmEnd(true)}>
                  End relationship
                </Button>
              )}
            </div>
            {(r.status === 'declined' || r.status === 'ended') &&
              a.can('agency:clients:manage') && (
                <div className="mt-4 border-t border-line pt-4">
                  <InviteClient agencyId={a.agencyId} initialSlug={r.client.slug} />
                </div>
              )}
          </Card>

          {isActive && !a.delegating && <DelegationNotice />}
          {isActive && a.delegating && (
            <>
              {reports.error && (
                <LoadError
                  what="the client report"
                  error={reports.error}
                  onRetry={() => void reports.refetch()}
                />
              )}
              {reports.isLoading && <Skeleton className="h-24" />}
              {report && (
                <StatGroup title="At a glance">
                  <StatTile label="Campaigns" value={count(report.campaigns.total)} />
                  <StatTile
                    label="Active campaigns"
                    value={count(report.campaigns.byStatus.ACTIVE ?? 0)}
                  />
                  <StatTile
                    label="Pending applications"
                    value={count(report.pendingApplications)}
                  />
                  <StatTile label="Active creators" value={count(report.activeCreators)} />
                  <StatTile
                    label="Tracked views"
                    value={null}
                    note="Arrives with content tracking"
                  />
                </StatGroup>
              )}
              <section className="flex flex-col gap-3">
                <h2 className="text-lg font-semibold text-fg">Campaigns</h2>
                {campaigns.isLoading && <Skeleton className="h-32" />}
                {campaigns.error && (
                  <LoadError
                    what="this client's campaigns"
                    error={campaigns.error}
                    onRetry={() => void campaigns.refetch()}
                  />
                )}
                {campaigns.data && <CampaignTable rows={campaigns.data.data} showClient={false} />}
                {(page.stack.length > 0 || nextCursor) && (
                  <CursorPagination
                    label="Campaign pages"
                    hasPrevious={page.stack.length > 0}
                    hasNext={!!nextCursor}
                    onPrevious={() => setPage(prevPage)}
                    onNext={() => nextCursor && setPage((p) => nextPage(p, nextCursor))}
                  />
                )}
              </section>
            </>
          )}

          <Dialog
            open={confirmEnd}
            onClose={() => setConfirmEnd(false)}
            title={`End the relationship with ${r.client.name}?`}
            description="Your agency loses access to this client's campaigns on the next request. The campaigns stay with the client. You would need a new invitation to work together again."
            footer={
              <>
                <Button variant="secondary" className={TAP} onClick={() => setConfirmEnd(false)}>
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  className={TAP}
                  loading={end.isPending}
                  onClick={() => end.mutate()}
                >
                  End relationship
                </Button>
              </>
            }
          />
        </>
      )}
    </div>
  );
}
