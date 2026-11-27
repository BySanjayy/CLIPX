'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import {
  ORG_ROLES,
  ORG_ROLES_BY_TYPE,
  type MemberDto,
  type OrganizationDto,
  type OrgType,
} from '@clipx/contracts';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  useToast,
} from '@clipx/ui';
import { api, ApiError, idempotencyKey } from '@/lib/api';
import { AgencyRequests } from './brand/agency-requests';
import { OrganizationBrands } from './brand/brands-manager';
import { LoadError, NoOrganization, TAP, errText, useActiveOrg } from './brand/common';

const roleLabel = (r: string) => r.replace(/_/g, ' ');
const OWNER_ROLES = new Set(['brand_owner', 'agency_owner']);

export function TeamScreen({ area = 'brand' }: { area?: 'brand' | 'agency' }) {
  const org = useActiveOrg();
  const orgId = org.orgId;
  const qc = useQueryClient();
  const canRead = org.can('org:members:read');
  const members = useQuery({
    queryKey: ['members', orgId],
    queryFn: () => api<MemberDto[]>(`/organizations/${orgId}/members`),
    enabled: !!orgId && canRead,
  });
  // Invitable roles follow the organization type (agencies use agency roles); owners are not invited.
  const roles = (ORG_ROLES_BY_TYPE[(org.orgType ?? 'brand') as OrgType] ?? []).filter(
    (r) => !OWNER_ROLES.has(r),
  );
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<(typeof ORG_ROLES)[number] | ''>('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const chosenRole = role || roles[roles.length - 1] || 'brand_member';
  const invite = useMutation({
    mutationFn: () =>
      api(`/organizations/${orgId}/invitations`, {
        method: 'POST',
        body: { email, role: chosenRole },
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

  if (org.loading) return <Skeleton className="h-40" />;
  if (!orgId) return <NoOrganization area={area} />;
  if (!canRead) return <Alert tone="info">Your role cannot view the team list.</Alert>;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Team</h1>
      {org.can('org:members:invite') && (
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
                    className="h-11"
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
              <Select
                id="invite-role"
                className="h-11"
                value={chosenRole}
                onChange={(e) => setRole(e.target.value as typeof role)}
              >
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r)}
                  </option>
                ))}
              </Select>
            </div>
            <Button type="submit" className={TAP} loading={invite.isPending}>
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
      {members.isLoading && <Skeleton className="h-24" />}
      {members.error && (
        <LoadError
          what="the team list"
          error={members.error}
          onRetry={() => void members.refetch()}
        />
      )}
      {members.data && (
        <Card>
          <h2 className="sr-only">Members</h2>
          <ul className="flex flex-col divide-y divide-line">
            {members.data.map((m) => (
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
      )}
    </div>
  );
}

export function OrganizationsScreen() {
  const qc = useQueryClient();
  const toast = useToast();
  const active = useActiveOrg();
  const orgs = useQuery({
    queryKey: ['organizations'],
    queryFn: () => api<OrganizationDto[]>('/organizations?limit=100'),
  });
  const [name, setName] = useState('');
  const [type, setType] = useState<OrgType>('brand');
  const [error, setError] = useState<string | null>(null);
  const keyRef = useRef<string | null>(null);
  const create = useMutation({
    mutationFn: () => {
      keyRef.current ??= idempotencyKey();
      return api<OrganizationDto>('/organizations', {
        method: 'POST',
        body: { name, type },
        headers: { 'Idempotency-Key': keyRef.current },
      });
    },
    onSuccess: (o) => {
      keyRef.current = null;
      setName('');
      toast(`Organization "${o.name}" created.`, 'success');
      void qc.invalidateQueries();
    },
    onError: (e) => setError(errText(e, 'Could not create organization.')),
  });
  const switchTo = useMutation({
    mutationFn: (organizationId: string) =>
      api('/me/workspaces/switch', { method: 'POST', body: { organizationId } }),
    onSuccess: () => {
      toast('Workspace switched.', 'success');
      void qc.invalidateQueries();
    },
    onError: (e) => toast(errText(e, 'Could not switch workspace.'), 'danger'),
  });

  return (
    <div className="flex max-w-5xl flex-col gap-8">
      <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Organizations</h1>
      <Card>
        <form
          className="flex flex-col gap-4 md:flex-row md:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            create.mutate();
          }}
        >
          <div className="flex-1">
            <Field id="org-name" label="New organization name" error={error ?? undefined}>
              {(p) => (
                <Input
                  {...p}
                  className="h-11"
                  required
                  minLength={2}
                  maxLength={120}
                  value={name}
                  onChange={(e) => {
                    keyRef.current = null;
                    setName(e.target.value);
                  }}
                />
              )}
            </Field>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="org-type" className="text-sm font-medium text-fg">
              Type
            </label>
            <Select
              id="org-type"
              className="h-11"
              value={type}
              onChange={(e) => {
                keyRef.current = null;
                setType(e.target.value as OrgType);
              }}
            >
              <option value="brand">Brand</option>
              <option value="agency">Agency</option>
            </Select>
          </div>
          <Button type="submit" className={TAP} loading={create.isPending}>
            Create
          </Button>
        </form>
      </Card>

      <section className="flex flex-col gap-3" aria-labelledby="orgs-heading">
        <h2 id="orgs-heading" className="text-xl font-semibold text-fg">
          Your organizations
        </h2>
        {orgs.isLoading && <Skeleton className="h-20" />}
        {orgs.error && (
          <LoadError
            what="your organizations"
            error={orgs.error}
            onRetry={() => void orgs.refetch()}
          />
        )}
        {orgs.data?.length === 0 && (
          <EmptyState
            title="No organizations yet"
            description="Create a brand organization above to run campaigns, or an agency to manage campaigns for clients."
          />
        )}
        {!!orgs.data?.length && (
          <ul className="grid gap-3 md:grid-cols-2">
            {orgs.data.map((o) => {
              const isActive = o.id === active.orgId;
              return (
                <li key={o.id}>
                  <Card className="flex h-full flex-col gap-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="font-semibold break-words text-fg">{o.name}</p>
                      {isActive && <Badge tone="success">Current workspace</Badge>}
                    </div>
                    <p className="text-xs text-fg-muted">
                      {o.type === 'agency' ? 'Agency' : 'Brand'} · your role: {roleLabel(o.myRole)}
                      {o.status !== 'active' ? ` · ${o.status}` : ''}
                    </p>
                    <p className="text-xs break-all text-fg-secondary">URL name: {o.slug}</p>
                    {o.type === 'brand' && (
                      <p className="text-xs text-fg-muted">
                        An agency needs this URL name to invite the organization as a client.
                      </p>
                    )}
                    {!isActive && o.status === 'active' && (
                      <div className="mt-auto pt-1">
                        <Button
                          variant="secondary"
                          className={TAP}
                          loading={switchTo.isPending && switchTo.variables === o.id}
                          onClick={() => switchTo.mutate(o.id)}
                          aria-label={`Switch to this workspace: ${o.name}`}
                        >
                          Switch to this workspace
                        </Button>
                      </div>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {active.orgId && (
        <OrganizationBrands
          orgId={active.orgId}
          orgName={active.orgName}
          canManage={active.can('org:brands:manage')}
        />
      )}
      {active.orgId && active.orgType === 'brand' && (
        <AgencyRequests orgId={active.orgId} canRespond={active.can('org:update')} />
      )}
    </div>
  );
}
