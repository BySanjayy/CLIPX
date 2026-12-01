'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Copy } from 'lucide-react';
import {
  CAMPAIGN_INVITATION_DEFAULT_DAYS,
  CAMPAIGN_INVITATION_MAX_DAYS,
  CAMPAIGN_INVITATION_STATUSES,
  JOINABLE_STATUSES,
  type CampaignInvitationDto,
} from '@clipx/contracts';
import {
  Alert,
  Badge,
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
} from '@clipx/ui';
import { api, apiWithMeta } from '@/lib/api';
import { human, intInput, whenIst } from './format';
import {
  FieldErrorList,
  LoadError,
  TAP,
  errText,
  firstPage,
  nextPage,
  prevPage,
  type CursorState,
} from './shared';
import type { CampaignDetail } from './types';

/**
 * Where a private-campaign invitation link points. The creator-side landing page accepts
 * it with POST /campaign-invitations/:token/accept (SITEMAP: /invite/[token]).
 */
export const campaignInviteUrl = (token: string) =>
  `${window.location.origin}/campaign-invitations/${encodeURIComponent(token)}`;

const INVITABLE = new Set([
  'DRAFT',
  'PENDING_REVIEW',
  'APPROVED',
  'FUNDING_REQUIRED',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
]);

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pending',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  REVOKED: 'Revoked',
  EXPIRED: 'Expired',
};

/** Invitations tab (private campaigns): create LINK or ASSIGNED invitations, list, revoke. */
export function InvitationsTab({ campaign }: { campaign: CampaignDetail }) {
  const qc = useQueryClient();
  const typeId = useId();
  const filterId = useId();
  const [type, setType] = useState<'LINK' | 'ASSIGNED'>('LINK');
  const [handle, setHandle] = useState('');
  const [maxUses, setMaxUses] = useState('');
  const [days, setDays] = useState(String(CAMPAIGN_INVITATION_DEFAULT_DAYS));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [createError, setCreateError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState<CursorState>(firstPage);
  const [revoking, setRevoking] = useState<CampaignInvitationDto | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ['campaign-invitations', campaign.id, status, page.cursor],
    queryFn: () => {
      const qs = new URLSearchParams({ limit: '20' });
      if (status) qs.set('status', status);
      if (page.cursor) qs.set('cursor', page.cursor);
      return apiWithMeta<CampaignInvitationDto[]>(`/campaigns/${campaign.id}/invitations?${qs}`);
    },
  });

  const canInvite = INVITABLE.has(campaign.status);
  // A creator can open a private campaign only once it is live, so the API notifies them of an
  // invitation then (at once when the campaign is already live).
  const live = JOINABLE_STATUSES.includes(campaign.status);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreated(null);
    setLink(null);
    setCopied(false);
    const errs: Record<string, string> = {};
    const d = intInput(days, 1, CAMPAIGN_INVITATION_MAX_DAYS);
    if (!d.ok || d.value == null)
      errs.expiresInDays = `Enter 1 to ${CAMPAIGN_INVITATION_MAX_DAYS} days`;
    const m = intInput(maxUses, 1, 10_000);
    if (type === 'LINK' && !m.ok) errs.maxUses = m.error;
    const h = handle.trim().replace(/^@/, '').toLowerCase();
    if (type === 'ASSIGNED' && !/^[a-z0-9_]{3,40}$/.test(h)) {
      errs.creatorHandle = 'Enter a creator username (3 to 40 letters, numbers or underscores)';
    }
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) return;
    const expiresInDays = d.ok && d.value != null ? d.value : CAMPAIGN_INVITATION_DEFAULT_DAYS;
    const body =
      type === 'LINK'
        ? { type, expiresInDays, ...(m.ok && m.value != null ? { maxUses: m.value } : {}) }
        : { type, creatorHandle: h, expiresInDays };
    setBusy(true);
    try {
      const inv = await api<CampaignInvitationDto>(`/campaigns/${campaign.id}/invitations`, {
        method: 'POST',
        body,
      });
      if (inv.token) setLink(campaignInviteUrl(inv.token));
      else {
        const who = `@${inv.creator?.handle ?? h}`;
        setCreated(
          live
            ? `Invitation sent to ${who}.`
            : `Invitation saved for ${who}. They are notified when the campaign is live.`,
        );
      }
      setHandle('');
      setMaxUses('');
      setPage(firstPage);
      await qc.invalidateQueries({ queryKey: ['campaign-invitations', campaign.id] });
    } catch (err) {
      setCreateError(err);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const revoke = async () => {
    if (!revoking) return;
    setRevokeBusy(true);
    setRevokeError(null);
    try {
      await api(`/campaigns/${campaign.id}/invitations/${revoking.id}`, { method: 'DELETE' });
      setRevoking(null);
      await qc.invalidateQueries({ queryKey: ['campaign-invitations', campaign.id] });
    } catch (err) {
      setRevoking(null);
      setRevokeError(errText(err, 'The invitation could not be revoked.'));
    } finally {
      setRevokeBusy(false);
    }
  };

  const rows = list.data?.data ?? [];
  const next = list.data?.meta?.pagination?.nextCursor ?? null;

  return (
    <div className="flex flex-col gap-4">
      {canInvite ? (
        <Card>
          <form onSubmit={create} noValidate className="flex flex-col gap-4">
            <h3 className="text-base font-semibold text-fg">Invite creators</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={typeId}>Invitation type</Label>
                <Select
                  id={typeId}
                  className={TAP}
                  value={type}
                  onChange={(e) => setType(e.target.value as 'LINK' | 'ASSIGNED')}
                >
                  <option value="LINK">Shareable link</option>
                  <option value="ASSIGNED">A specific creator</option>
                </Select>
              </div>
              {type === 'ASSIGNED' ? (
                <Field
                  id="invite-handle"
                  label="Creator username"
                  error={fieldErrors.creatorHandle}
                  hint={
                    live
                      ? 'This campaign is live, so the creator is notified straight away.'
                      : 'The creator is notified when the campaign is live, not before.'
                  }
                >
                  {(p) => (
                    <Input
                      {...p}
                      className={TAP}
                      value={handle}
                      autoComplete="off"
                      maxLength={41}
                      onChange={(e) => setHandle(e.target.value)}
                    />
                  )}
                </Field>
              ) : (
                <Field
                  id="invite-max-uses"
                  label="Maximum uses"
                  error={fieldErrors.maxUses}
                  hint="Optional. Leave empty for no limit."
                >
                  {(p) => (
                    <Input
                      {...p}
                      className={TAP}
                      inputMode="numeric"
                      value={maxUses}
                      maxLength={6}
                      onChange={(e) => setMaxUses(e.target.value)}
                    />
                  )}
                </Field>
              )}
              <Field
                id="invite-days"
                label="Expires after (days)"
                error={fieldErrors.expiresInDays}
                hint={
                  live
                    ? `1 to ${CAMPAIGN_INVITATION_MAX_DAYS} days.`
                    : `1 to ${CAMPAIGN_INVITATION_MAX_DAYS} days, counted from today, not from the day the campaign goes live.`
                }
              >
                {(p) => (
                  <Input
                    {...p}
                    className={TAP}
                    inputMode="numeric"
                    value={days}
                    maxLength={2}
                    onChange={(e) => setDays(e.target.value)}
                  />
                )}
              </Field>
            </div>
            <div>
              <Button type="submit" className={TAP} loading={busy}>
                {type === 'LINK' ? 'Create link' : 'Send invitation'}
              </Button>
            </div>
          </form>
          {link && (
            <div className="mt-4 flex flex-col gap-2 rounded-control border border-warning bg-surface-muted p-4">
              <p className="text-sm font-semibold text-fg">
                Copy this link now. It is shown only once and cannot be recovered.
              </p>
              <Field id="invite-link" label="Invitation link">
                {(p) => (
                  <Input
                    {...p}
                    className={TAP}
                    readOnly
                    value={link}
                    onFocus={(e) => e.target.select()}
                  />
                )}
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" className={TAP} onClick={copy}>
                  <Copy className="size-4" aria-hidden /> Copy link
                </Button>
                <span role="status" className="text-sm text-fg-secondary">
                  {copied ? 'Link copied.' : ''}
                </span>
              </div>
            </div>
          )}
          {created && (
            <Alert tone="success" className="mt-4">
              {created}
            </Alert>
          )}
          {createError != null && (
            <Alert tone="danger" className="mt-4">
              <p>{errText(createError, 'The invitation could not be created.')}</p>
              <FieldErrorList error={createError} />
            </Alert>
          )}
        </Card>
      ) : (
        <p className="text-sm text-fg-secondary">
          This campaign no longer takes new invitations in its current state.
        </p>
      )}

      <div className="flex w-full flex-col gap-1.5 sm:w-56">
        <Label htmlFor={filterId}>Invitation status</Label>
        <Select
          id={filterId}
          className={TAP}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(firstPage);
          }}
        >
          <option value="">All</option>
          {CAMPAIGN_INVITATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </Select>
      </div>
      {revokeError && <Alert tone="danger">{revokeError}</Alert>}
      {list.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : list.error ? (
        <LoadError what="the invitations" error={list.error} onRetry={() => list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title={status ? 'No invitations with this status' : 'No invitations yet'} />
      ) : (
        <>
          <ul aria-label="Invitations" className="flex flex-col gap-2">
            {rows.map((i) => (
              <li
                key={i.id}
                className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium text-fg">
                    {i.type === 'LINK' ? 'Shareable link' : `@${i.creator?.handle ?? 'creator'}`}
                  </p>
                  <p className="text-xs text-fg-secondary">
                    Used {i.useCount}
                    {i.maxUses != null ? ` of ${i.maxUses}` : ''} · Expires {whenIst(i.expiresAt)} ·
                    Created {whenIst(i.createdAt)}
                  </p>
                  <Badge
                    tone={
                      i.status === 'PENDING'
                        ? 'info'
                        : i.status === 'ACCEPTED'
                          ? 'success'
                          : 'neutral'
                    }
                    className="mt-1 border border-line"
                  >
                    {STATUS_LABEL[i.status] ?? human(i.status)}
                  </Badge>
                </div>
                {i.status === 'PENDING' && (
                  <Button variant="ghost" className={TAP} onClick={() => setRevoking(i)}>
                    Revoke
                    <span className="sr-only">
                      {i.type === 'LINK'
                        ? ' shareable link'
                        : ` invitation for @${i.creator?.handle ?? ''}`}
                    </span>
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <CursorPagination
            label="Invitation pages"
            hasPrevious={page.stack.length > 0}
            hasNext={!!next}
            onPrevious={() => setPage(prevPage(page))}
            onNext={() => next && setPage(nextPage(page, next))}
          />
        </>
      )}

      <Dialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title="Revoke this invitation?"
        description="It stops working straight away. Creators who already joined stay in the campaign."
        footer={
          <>
            <Button variant="secondary" className={TAP} onClick={() => setRevoking(null)}>
              Keep invitation
            </Button>
            <Button variant="destructive" className={TAP} loading={revokeBusy} onClick={revoke}>
              Revoke
            </Button>
          </>
        }
      />
    </div>
  );
}
