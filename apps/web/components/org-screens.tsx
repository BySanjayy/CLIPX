'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ORG_ROLES, type MemberDto, type OrganizationDto } from '@clipx/contracts';
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Skeleton } from '@clipx/ui';
import { api, ApiError, idempotencyKey } from '@/lib/api';
import { useMe, usePermissions } from './use-me';

const roleLabel = (r: string) => r.replace(/_/g, ' ');

export function TeamScreen() {
  const me = useMe();
  const orgId = me.data?.activeOrganizationId ?? null;
  const perms = usePermissions(!!me.data);
  const can = (p: string) => perms.data?.organization?.permissions.includes(p) ?? false;
  const qc = useQueryClient();
  const members = useQuery({
    queryKey: ['members', orgId],
    queryFn: () => api<MemberDto[]>(`/organizations/${orgId}/members`),
    enabled: !!orgId && can('org:members:read'),
  });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<(typeof ORG_ROLES)[number]>('brand_member');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const invite = useMutation({
    mutationFn: () =>
      api(`/organizations/${orgId}/invitations`, {
        method: 'POST',
        body: { email, role },
        headers: { 'Idempotency-Key': idempotencyKey() },
      }),
    onSuccess: () => {
      setMsg({ tone: 'success', text: `Invitation sent to ${email}.` });
      setEmail('');
      void qc.invalidateQueries({ queryKey: ['members', orgId] });
    },
    onError: (e) =>
      setMsg({
        tone: 'danger',
        text: e instanceof ApiError ? e.message : 'Could not send invitation.',
      }),
  });

  if (!orgId)
    return (
      <EmptyState
        title="No organization selected"
        description="Switch to a brand workspace from the top bar."
      />
    );
  if (perms.isLoading) return <Skeleton className="h-40" />;
  if (!can('org:members:read'))
    return <Alert tone="info">Your role cannot view the team list.</Alert>;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Team</h1>
      {can('org:members:invite') && (
        <Card>
          <form
            className="flex flex-col gap-4 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              setMsg(null);
              invite.mutate();
            }}
          >
            <div className="flex-1">
              <Field id="invite-email" label="Invite by email">
                {(p) => (
                  <Input
                    {...p}
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                )}
              </Field>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="invite-role" className="text-sm font-medium text-fg">
                Role
              </label>
              <select
                id="invite-role"
                className="h-10 rounded-control border border-line-control bg-surface px-3 text-sm text-fg"
                value={role}
                onChange={(e) => setRole(e.target.value as typeof role)}
              >
                {['brand_admin', 'brand_moderator', 'brand_analyst', 'brand_member'].map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r)}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" loading={invite.isPending}>
              Send invite
            </Button>
          </form>
          {msg && (
            <Alert tone={msg.tone} className="mt-4">
              {msg.text}
            </Alert>
          )}
        </Card>
      )}
      <Card>
        <ul className="flex flex-col divide-y divide-line">
          {members.data?.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-fg">{m.displayName}</p>
                <p className="truncate text-xs text-fg-muted">{m.email}</p>
              </div>
              <Badge>{roleLabel(m.role)}</Badge>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

export function OrganizationsScreen() {
  const qc = useQueryClient();
  const orgs = useQuery({
    queryKey: ['organizations'],
    queryFn: () => api<OrganizationDto[]>('/organizations'),
  });
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () =>
      api<OrganizationDto>('/organizations', {
        method: 'POST',
        body: { name, type: 'brand' },
        headers: { 'Idempotency-Key': idempotencyKey() },
      }),
    onSuccess: () => {
      setName('');
      void qc.invalidateQueries();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not create organization.'),
  });
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Organizations</h1>
      <Card>
        <form
          className="flex flex-col gap-4 sm:flex-row sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            create.mutate();
          }}
        >
          <div className="flex-1">
            <Field id="org-name" label="New brand organization" error={error ?? undefined}>
              {(p) => (
                <Input
                  {...p}
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              )}
            </Field>
          </div>
          <Button type="submit" loading={create.isPending}>
            Create
          </Button>
        </form>
      </Card>
      {orgs.data?.length === 0 && <EmptyState title="No organizations yet" />}
      <ul className="grid gap-3 sm:grid-cols-2">
        {orgs.data?.map((o) => (
          <li key={o.id}>
            <Card className="flex flex-col gap-1">
              <p className="font-semibold text-fg">{o.name}</p>
              <p className="text-xs text-fg-muted">
                {o.type} · your role: {roleLabel(o.myRole)}
              </p>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
