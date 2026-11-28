'use client';

import { useQuery } from '@tanstack/react-query';
import type { CampaignStatus } from '@clipx/contracts';
import { Alert, Badge, Button, type BadgeTone } from '@clipx/ui';
import { api, ApiError } from '@/lib/api';
import { useMe, usePermissions } from '../use-me';
import { STATUS_LABEL, human } from './format';
import type { CampaignDetail, FileDto } from './types';

/**
 * Shared pieces of the campaign screens. Permission checks here only shape the UI;
 * every call is authorised again by the API.
 */

/** 44 px minimum target (WCAG 2.5.8 / MS §7) for buttons and links. */
export const TAP = 'min-h-11';

const STATUS_TONE: Partial<Record<CampaignStatus, BadgeTone>> = {
  ACTIVE: 'success',
  SCHEDULED: 'info',
  PENDING_REVIEW: 'info',
  APPROVED: 'info',
  FUNDING_REQUIRED: 'warning',
  PAUSED: 'warning',
  SUBMISSIONS_CLOSED: 'warning',
  SETTLING: 'warning',
  REJECTED: 'danger',
  CANCELLED: 'danger',
  SUSPENDED: 'danger',
};

/** Text first, colour second (WCAG 1.4.1). */
export function CampaignStatusBadge({ status }: { status: string }) {
  return (
    <Badge tone={STATUS_TONE[status as CampaignStatus] ?? 'neutral'} className="border border-line">
      <span className="sr-only">Status: </span>
      {STATUS_LABEL[status as CampaignStatus] ?? human(status)}
    </Badge>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  badges,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  badges?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0 max-w-full">
        <h1 className="text-2xl font-bold tracking-tight break-words text-fg sm:text-3xl">
          {title}
        </h1>
        {badges && <div className="mt-2 flex flex-wrap items-center gap-2">{badges}</div>}
        {description && <p className="mt-1 max-w-2xl text-sm text-fg-secondary">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export const errText = (e: unknown, fallback = 'Something went wrong. Please try again.') =>
  e instanceof ApiError ? e.message : fallback;

export const isCode = (e: unknown, code: string) => e instanceof ApiError && e.code === code;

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
    <Alert tone={denied || missing ? 'info' : 'danger'}>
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

/** Field errors from an API error, as one readable list (keys are API field paths). */
export function FieldErrorList({ error }: { error: unknown }) {
  if (!(error instanceof ApiError)) return null;
  const entries = Object.entries(error.fields);
  if (entries.length === 0) return null;
  return (
    <ul className="mt-1 list-disc pl-5">
      {entries.map(([k, v]) => (
        <li key={k}>
          {human(k.split('.').pop() ?? k)}: {v}
        </li>
      ))}
    </ul>
  );
}

/** Signed-in user's active organization and its display permissions. */
export function useActiveOrg() {
  const me = useMe();
  const signedIn = !!me.data;
  const perms = usePermissions(signedIn);
  const orgId = me.data?.activeOrganizationId ?? null;
  const org = perms.data?.organization;
  const orgPerms = org && org.organizationId === orgId ? org.permissions : [];
  return {
    orgId,
    loading: me.isLoading || (signedIn && perms.isLoading),
    error: me.error ?? perms.error ?? null,
    can: (p: string) => orgPerms.includes(p),
    platform: perms.data?.platform ?? [],
  };
}

/** Campaign detail (GET /campaigns/:id). */
export function useCampaign(id: string) {
  return useQuery({
    queryKey: ['campaign', id],
    queryFn: () => api<CampaignDetail>(`/campaigns/${id}`),
  });
}

/** Permissions the API reported for this viewer on this campaign's organization. */
export const campaignCan = (c: CampaignDetail | undefined, p: string) =>
  !!c?.viewer.permissions?.includes(p);

/**
 * D-035: budget, funding, activity and the creator export need the organization permission
 * analytics:read (owners, admins, analysts, agency owners and managers). Moderators and members
 * get 403 from those endpoints, so the screens do not call them and say why instead.
 */
export const ANALYTICS_PERMISSION = 'analytics:read';
export const BUDGET_RESTRICTED =
  'Budget and funding figures are visible to organization owners, admins and analysts.';
export const ACTIVITY_RESTRICTED =
  'Campaign activity and change history are visible to organization owners, admins and analysts.';
export const EXPORT_RESTRICTED =
  'The creator export (CSV) is available to organization owners, admins and analysts.';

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

function readCookie(name: string): string | undefined {
  return document.cookie
    .split('; ')
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

async function csrf(): Promise<string> {
  const existing = readCookie('clipx_csrf');
  if (existing) return decodeURIComponent(existing);
  const res = await fetch('/api/v1/auth/csrf', { credentials: 'same-origin' });
  const body = (await res.json()) as { data: { csrfToken: string } };
  const minted = readCookie('clipx_csrf');
  return minted ? decodeURIComponent(minted) : body.data.csrfToken;
}

async function errorFrom(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as {
    error?: { code?: string; message?: string; details?: { fields?: Record<string, string> } };
  } | null;
  return new ApiError(
    res.status,
    body?.error?.code ?? 'INTERNAL_ERROR',
    body?.error?.message ?? 'Something went wrong. Please try again.',
    body?.error?.details?.fields ?? {},
  );
}

/** POST /files (raw body, D-025). FEATURE_DISABLED (403) when uploads are off. */
export async function uploadFile(
  file: File,
  purpose: 'campaign_asset',
  organizationId: string,
): Promise<FileDto> {
  const qs = new URLSearchParams({ purpose, organizationId });
  const send = async () =>
    fetch(`/api/v1/files?${qs.toString()}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': file.type || 'application/octet-stream',
        'X-Filename': encodeURIComponent(file.name),
        'X-CSRF-Token': await csrf(),
      },
      body: file,
    });
  let res = await send();
  if (res.status === 401) {
    // Expired access token: one silent refresh through the shared client, then retry.
    await api('/me').catch(() => undefined);
    res = await send();
  }
  if (!res.ok) throw await errorFrom(res);
  return ((await res.json()) as { data: FileDto }).data;
}

/** GET /campaigns/:id/export: CSV download through the authorised API route. */
export async function downloadExport(campaignId: string, slug: string): Promise<void> {
  const get = () =>
    fetch(`/api/v1/campaigns/${campaignId}/export`, {
      credentials: 'same-origin',
      headers: { Accept: 'text/csv' },
    });
  let res = await get();
  if (res.status === 401) {
    await api('/me').catch(() => undefined);
    res = await get();
  }
  if (!res.ok) throw await errorFrom(res);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `campaign-${slug}-creators.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
