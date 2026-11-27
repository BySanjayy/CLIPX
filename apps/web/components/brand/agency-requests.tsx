'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { AgencyRelationshipDto, NotificationDto } from '@clipx/contracts';
import { Alert, Button, Card, Dialog, Skeleton, useToast } from '@clipx/ui';
import { api, apiWithMeta } from '@/lib/api';
import {
  AGENCY_ACCESS_LIMITS,
  AGENCY_ACCESS_SUMMARY,
  LoadError,
  RelationshipStatusBadge,
  TAP,
  errText,
  when,
} from './common';

interface ActivityItem {
  id: string;
  entityType: string;
  entityId: string;
}

const MAX_RELATIONSHIPS = 50;

/**
 * The API has no "list agency relationships of a client organization" endpoint, so the ids are
 * collected from what exists: the organization's activity feed (every relationship change writes
 * an audit row for both organizations) and this user's agency invitation notifications. Each id
 * is then read through GET /agency-relationships/:id, which re-checks access.
 */
async function loadClientRelationships(orgId: string): Promise<AgencyRelationshipDto[]> {
  const ids = new Set<string>();
  let cursor: string | null | undefined;
  for (let page = 0; page < 3; page++) {
    const { data, meta } = await apiWithMeta<ActivityItem[]>(
      `/organizations/${orgId}/activity?limit=100${cursor ? `&cursor=${cursor}` : ''}`,
    );
    for (const a of data) if (a.entityType === 'agency_client') ids.add(a.entityId);
    cursor = meta?.pagination?.nextCursor;
    if (!cursor) break;
  }
  try {
    const notes = await api<NotificationDto[]>('/notifications?limit=100');
    for (const n of notes) {
      const rel = n.data.relationshipId;
      if (
        n.type === 'agency_client_invitation' &&
        n.data.clientOrganizationId === orgId &&
        typeof rel === 'string'
      )
        ids.add(rel);
    }
  } catch {
    // Notifications are a secondary source; the activity feed above is enough on its own.
  }
  const rels = await Promise.all(
    [...ids]
      .slice(0, MAX_RELATIONSHIPS)
      .map((id) => api<AgencyRelationshipDto>(`/agency-relationships/${id}`).catch(() => null)),
  );
  return rels
    .filter((r): r is AgencyRelationshipDto => !!r && r.client.id === orgId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

type Action = 'accept' | 'decline' | 'end';
const ACTION_COPY: Record<Action, { title: (a: string) => string; confirm: string; done: string }> =
  {
    accept: {
      title: (a) => `Give ${a} access to your campaigns?`,
      confirm: 'Accept invitation',
      done: 'accepted. The agency can now work on your campaigns.',
    },
    decline: {
      title: (a) => `Decline the invitation from ${a}?`,
      confirm: 'Decline invitation',
      done: 'declined.',
    },
    end: {
      title: (a) => `End the relationship with ${a}?`,
      confirm: 'End relationship',
      done: 'ended. The agency no longer has access.',
    },
  };

/** Client side of agency delegation (D-031): respond to invitations, end active relationships. */
export function AgencyRequests({ orgId, canRespond }: { orgId: string; canRespond: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const rels = useQuery({
    queryKey: ['client-agency-relationships', orgId],
    queryFn: () => loadClientRelationships(orgId),
  });
  const [pending, setPending] = useState<{ action: Action; rel: AgencyRelationshipDto } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const act = useMutation({
    mutationFn: ({ action, rel }: { action: Action; rel: AgencyRelationshipDto }) =>
      api<AgencyRelationshipDto>(`/agency-relationships/${rel.id}/${action}`, { method: 'POST' }),
    onSuccess: (rel, { action }) => {
      setPending(null);
      toast(`Relationship with ${rel.agency.name} ${ACTION_COPY[action].done}`, 'success');
      void qc.invalidateQueries({ queryKey: ['client-agency-relationships', orgId] });
    },
    onError: (e) => {
      setPending(null);
      setError(errText(e, 'Could not update the relationship.'));
      void qc.invalidateQueries({ queryKey: ['client-agency-relationships', orgId] });
    },
  });

  const all = rels.data ?? [];
  const invited = all.filter((r) => r.status === 'invited');
  const active = all.filter((r) => r.status === 'active');
  const past = all.filter((r) => r.status === 'declined' || r.status === 'ended');
  const open = (action: Action, rel: AgencyRelationshipDto) => {
    setError(null);
    setPending({ action, rel });
  };

  return (
    <section className="flex flex-col gap-4" aria-labelledby="agency-heading">
      <div>
        <h2 id="agency-heading" className="text-xl font-semibold text-fg">
          Agencies
        </h2>
        <p className="text-sm text-fg-secondary">
          Agencies can ask to manage campaigns for this organization. They get access only after an
          owner or admin accepts.
        </p>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {rels.isLoading && <Skeleton className="h-24" />}
      {rels.error && (
        <LoadError
          what="agency relationships"
          error={rels.error}
          onRetry={() => void rels.refetch()}
        />
      )}
      {rels.data && all.length === 0 && (
        <p className="text-sm text-fg-secondary">No agency has invited this organization yet.</p>
      )}

      {invited.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-base font-semibold text-fg">Pending invitations</h3>
          <ul className="flex flex-col gap-3">
            {invited.map((r) => (
              <li key={r.id}>
                <Card className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold break-words text-fg">{r.agency.name}</p>
                      <p className="text-xs text-fg-muted">Invited {when(r.createdAt)}</p>
                    </div>
                    <RelationshipStatusBadge status={r.status} />
                  </div>
                  <p className="text-sm text-fg-secondary">
                    {r.agency.name} wants to work on this organization&apos;s campaigns.
                  </p>
                  {canRespond ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        className={TAP}
                        onClick={() => open('accept', r)}
                        aria-label={`Accept invitation from ${r.agency.name}`}
                      >
                        Accept
                      </Button>
                      <Button
                        variant="secondary"
                        className={TAP}
                        onClick={() => open('decline', r)}
                        aria-label={`Decline invitation from ${r.agency.name}`}
                      >
                        Decline
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm text-fg-muted">
                      Only owners and admins of this organization can respond.
                    </p>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        </div>
      )}

      {active.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="text-base font-semibold text-fg">Working with</h3>
          <ul className="flex flex-col divide-y divide-line rounded-card border border-line bg-surface">
            {active.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="font-medium break-words text-fg">{r.agency.name}</p>
                  <p className="text-xs text-fg-muted">
                    {r.acceptedAt ? `Since ${when(r.acceptedAt)}` : 'Active'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <RelationshipStatusBadge status={r.status} />
                  {canRespond && (
                    <Button
                      variant="ghost"
                      className={TAP}
                      onClick={() => open('end', r)}
                      aria-label={`End relationship with ${r.agency.name}`}
                    >
                      End
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {past.length > 0 && (
        <details className="rounded-card border border-line bg-surface p-4">
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-fg">
            Past agencies ({past.length})
          </summary>
          <ul className="mt-2 flex flex-col divide-y divide-line">
            {past.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-sm break-words text-fg">{r.agency.name}</span>
                <span className="flex items-center gap-2 text-xs text-fg-muted">
                  <RelationshipStatusBadge status={r.status} />
                  {r.endedAt ? when(r.endedAt) : when(r.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      <Dialog
        open={!!pending}
        onClose={() => setPending(null)}
        title={pending ? ACTION_COPY[pending.action].title(pending.rel.agency.name) : ''}
        footer={
          <>
            <Button variant="secondary" className={TAP} onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button
              className={TAP}
              variant={pending?.action === 'accept' ? 'primary' : 'destructive'}
              loading={act.isPending}
              onClick={() => pending && act.mutate(pending)}
            >
              {pending ? ACTION_COPY[pending.action].confirm : 'Confirm'}
            </Button>
          </>
        }
      >
        {pending?.action === 'accept' && (
          <div className="flex flex-col gap-3 text-sm text-fg-secondary">
            <p>While the relationship is active, members of {pending.rel.agency.name} can:</p>
            <ul className="list-disc pl-5">
              {AGENCY_ACCESS_SUMMARY.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ul>
            <p>{AGENCY_ACCESS_LIMITS}</p>
          </div>
        )}
        {pending?.action === 'decline' && (
          <p className="text-sm text-fg-secondary">
            The agency gets no access. It can send a new invitation later.
          </p>
        )}
        {pending?.action === 'end' && (
          <p className="text-sm text-fg-secondary">
            The agency loses access to your campaigns on its next request. Campaigns it worked on
            stay with your organization.
          </p>
        )}
      </Dialog>
    </section>
  );
}
