'use client';

import Link from 'next/link';
import type { CampaignStatus, OrgPermission, PlatformPermission } from '@clipx/contracts';
import { Alert, Badge, Button, EmptyState, type BadgeTone } from '@clipx/ui';
import { formatIst } from '@clipx/utilities/time-format';
import { ApiError } from '@/lib/api';
import { useMe, usePermissions, useWorkspaces } from '../use-me';

/**
 * Shared helpers for the brand, agency and admin screens (Phase 2 workstreams e, f).
 * Permission checks here only shape the UI; every API call is authorised server-side.
 */

/** 44 px minimum touch target for buttons and links that act as buttons. */
export const TAP = 'min-h-11';

export const human = (s: string) =>
  s
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());

export const when = (iso: string) => `${formatIst(new Date(iso))} IST`;

const NUMBER = new Intl.NumberFormat('en-IN');
export const count = (n: number) => NUMBER.format(n);

export const errText = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.message : fallback;

export const isApiError = (e: unknown, code: string) => e instanceof ApiError && e.code === code;

/** A link only when the stored value is a real http(s) URL (defence in depth for stored XSS). */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch {
    return null;
  }
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The signed-in user's active organization (me.activeOrganizationId) and display permissions. */
export function useActiveOrg() {
  const me = useMe();
  const signedIn = !!me.data;
  const perms = usePermissions(signedIn);
  const workspaces = useWorkspaces(signedIn);
  const orgId = me.data?.activeOrganizationId ?? null;
  const workspace = workspaces.data?.find((w) => w.organizationId === orgId) ?? null;
  const orgPerms =
    perms.data?.organization && perms.data.organization.organizationId === orgId
      ? perms.data.organization.permissions
      : [];
  const platform = perms.data?.platform ?? [];
  return {
    me: me.data ?? null,
    orgId,
    orgName: workspace?.name ?? null,
    orgType: workspace?.organizationType ?? null,
    role: perms.data?.organization?.role ?? null,
    loading: me.isLoading || perms.isLoading || (signedIn && workspaces.isLoading),
    error: me.error ?? perms.error ?? workspaces.error ?? null,
    can: (p: OrgPermission) => orgPerms.includes(p),
    canPlatform: (p: PlatformPermission) => platform.includes(p),
    /** Any permission string from GET /me/permissions, including ones newer than the contracts. */
    hasPlatform: (p: string) => platform.includes(p),
  };
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight break-words text-fg sm:text-3xl">
          {title}
        </h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-fg-secondary">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** Creator-only users (or users who left every organization) have no organization selected. */
export function NoOrganization({ area }: { area: 'brand' | 'agency' }) {
  return (
    <EmptyState
      title={area === 'agency' ? 'No agency workspace selected' : 'No organization selected'}
      description={
        area === 'agency'
          ? 'Switch to an agency workspace from the top bar. Agency tools work only inside an agency organization.'
          : 'You are in your creator workspace. Create a brand organization, or switch to one from the top bar, to see brand tools.'
      }
      action={
        <Link
          href="/brand/organizations"
          className={`${TAP} inline-flex items-center rounded-control px-3 text-sm font-semibold text-primary-ink underline-offset-4 hover:underline`}
        >
          Go to organizations
        </Link>
      }
    />
  );
}

export function LoadError({
  what,
  error,
  onRetry,
}: {
  what: string;
  error: unknown;
  onRetry?: () => void;
}) {
  const denied = error instanceof ApiError && error.status === 403;
  const missing = error instanceof ApiError && error.status === 404;
  return (
    <Alert tone={denied ? 'info' : 'danger'}>
      <p>
        {denied
          ? `Your role cannot view ${what}.`
          : missing
            ? `We could not find ${what}, or you do not have access to it.`
            : `Could not load ${what}. ${errText(error, '')}`.trim()}
      </p>
      {onRetry && !denied && !missing && (
        <Button variant="secondary" size="sm" className={`${TAP} mt-2`} onClick={onRetry}>
          Try again
        </Button>
      )}
    </Alert>
  );
}

const CAMPAIGN_TONE: Partial<Record<CampaignStatus, BadgeTone>> = {
  ACTIVE: 'success',
  SCHEDULED: 'info',
  PENDING_REVIEW: 'info',
  APPROVED: 'info',
  FUNDING_REQUIRED: 'warning',
  PAUSED: 'warning',
  SUBMISSIONS_CLOSED: 'warning',
  REJECTED: 'danger',
  CANCELLED: 'danger',
};

/** Text label first; colour is a secondary cue (WCAG 1.4.1). */
export function CampaignStatusBadge({ status }: { status: string }) {
  return (
    <Badge tone={CAMPAIGN_TONE[status as CampaignStatus] ?? 'neutral'}>
      <span className="sr-only">Status: </span>
      {human(status)}
    </Badge>
  );
}

/** Copy for values that need data which does not exist yet (EP §4: never invented). */
export function availabilityNote(status: string | undefined): string {
  if (status === 'available_with_payments_phase_4') return 'Arrives with payments';
  if (status === 'available_with_tracking_phase_3') return 'Arrives with content tracking';
  return 'Not tracked yet';
}

export function StatGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-fg">{title}</h2>
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {children}
      </div>
    </section>
  );
}

/** Previous/next stack for cursor-paged lists. */
export interface CursorState {
  cursor: string | undefined;
  stack: (string | undefined)[];
}
export const firstPage: CursorState = { cursor: undefined, stack: [] };
export const nextPage = (s: CursorState, next: string): CursorState => ({
  cursor: next,
  stack: [...s.stack, s.cursor],
});
export const prevPage = (s: CursorState): CursorState => ({
  cursor: s.stack[s.stack.length - 1],
  stack: s.stack.slice(0, -1),
});

const RELATIONSHIP: Record<string, { label: string; tone: BadgeTone }> = {
  invited: { label: 'Invitation pending', tone: 'info' },
  active: { label: 'Active', tone: 'success' },
  declined: { label: 'Declined', tone: 'neutral' },
  ended: { label: 'Ended', tone: 'neutral' },
};

/** Agency relationship (agency_clients) status as readable text. */
export function RelationshipStatusBadge({ status }: { status: string }) {
  const r = RELATIONSHIP[status] ?? { label: human(status), tone: 'neutral' as const };
  return <Badge tone={r.tone}>{r.label}</Badge>;
}

/** What an agency may do on a client organization (D-031). Shown before a client accepts. */
export const AGENCY_ACCESS_SUMMARY = [
  'Create, edit and publish your campaigns (agency owners can also change campaign budgets)',
  'Review applications, invitations and submissions for your campaigns',
  'See campaign analytics and activity',
];
export const AGENCY_ACCESS_LIMITS =
  'An agency never manages your members, organization settings, billing or funding. Either side can end the relationship, and access stops straight away.';
