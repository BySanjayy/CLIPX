'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { FileText } from 'lucide-react';
import { Alert, Badge, Button, Card, Dialog, EmptyState, Label, Select, Skeleton } from '@clipx/ui';
import { api, idempotencyKey } from '@/lib/api';
import { ASSET_KIND_LABEL, fileSize, whenIst } from './format';
import { LoadError, TAP, campaignCan, errText, isCode, uploadFile } from './shared';
import type { AssetDto, CampaignDetail, FileDto } from './types';

const KINDS = ['SOURCE_MATERIAL', 'BRAND_KIT', 'EXAMPLE_VIDEO', 'THUMBNAIL', 'COVER'] as const;
/** F5: files are frozen in review and once live; after approval a change means re-review. */
const LOCKED = new Set([
  'PENDING_REVIEW',
  'ACTIVE',
  'PAUSED',
  'SUBMISSIONS_CLOSED',
  'SETTLING',
  'COMPLETED',
  'CANCELLED',
  'ARCHIVED',
  'SUSPENDED',
]);
const RE_REVIEW = new Set(['APPROVED', 'FUNDING_REQUIRED', 'SCHEDULED']);
const ACCEPT = 'image/png,image/jpeg,image/webp,application/pdf,video/mp4';

const SCAN: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> =
  {
    clean: { label: 'Scan passed', tone: 'success' },
    pending: { label: 'Waiting for malware scan', tone: 'warning' },
    rejected: { label: 'Rejected by malware scan', tone: 'danger' },
  };

/** Assets tab: upload (POST /files, D-025), attach (POST /campaigns/:id/assets), remove. */
export function AssetsTab({ campaign }: { campaign: CampaignDetail }) {
  const qc = useQueryClient();
  const kindId = useId();
  const accessId = useId();
  const fileId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<string>('SOURCE_MATERIAL');
  const [access, setAccess] = useState<'MEMBERS_ONLY' | 'PUBLIC'>('MEMBERS_ONLY');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    tone: 'success' | 'info' | 'danger';
    text: string;
  } | null>(null);
  const [waiting, setWaiting] = useState<{ file: FileDto; kind: string; access: string } | null>(
    null,
  );
  const [removing, setRemoving] = useState<AssetDto | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);

  const canEdit = campaignCan(campaign, 'campaign:update') && !LOCKED.has(campaign.status);
  // A change after approval moves the campaign back to review, and a change to a campaign
  // that was not approved moves it back to draft (C20): refresh its status too.
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['campaign-assets', campaign.id] });
    if (RE_REVIEW.has(campaign.status) || campaign.status === 'REJECTED') {
      await qc.invalidateQueries({ queryKey: ['campaign', campaign.id] });
      await qc.invalidateQueries({ queryKey: ['campaign-activity', campaign.id] });
      await qc.invalidateQueries({ queryKey: ['org-campaigns'] });
    }
  };
  const q = useQuery({
    queryKey: ['campaign-assets', campaign.id],
    queryFn: () => api<AssetDto[]>(`/campaigns/${campaign.id}/assets`),
  });

  const attach = async (f: FileDto, k: string, a: string) => {
    if (f.scanStatus === 'rejected') {
      setWaiting(null);
      setMessage({
        tone: 'danger',
        text: `${f.name} was rejected by the malware scan and was not added.`,
      });
      return;
    }
    if (f.scanStatus !== 'clean') {
      setWaiting({ file: f, kind: k, access: a });
      setMessage({
        tone: 'info',
        text: `${f.name} was uploaded and is waiting for a malware scan. It can be added to the campaign once the scan passes.`,
      });
      return;
    }
    await api(`/campaigns/${campaign.id}/assets`, {
      method: 'POST',
      body: { fileId: f.id, kind: k, access: a },
      headers: { 'Idempotency-Key': idempotencyKey() },
    });
    setWaiting(null);
    setMessage({
      tone: RE_REVIEW.has(campaign.status) ? 'info' : 'success',
      text: RE_REVIEW.has(campaign.status)
        ? `${f.name} was added. The campaign went back to review because its files changed.`
        : `${f.name} was added.`,
    });
    await refresh();
  };

  const upload = async (e: React.FormEvent) => {
    e.preventDefault();
    const file = inputRef.current?.files?.[0];
    if (!file) {
      setMessage({ tone: 'danger', text: 'Choose a file to upload.' });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setMessage({ tone: 'danger', text: 'Files can be up to 10 MB.' });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const f = await uploadFile(file, 'campaign_asset', campaign.organizationId);
      if (inputRef.current) inputRef.current.value = '';
      await attach(f, kind, access);
    } catch (err) {
      setMessage({
        tone: 'danger',
        text: isCode(err, 'FEATURE_DISABLED')
          ? 'File uploads are turned off in this environment, so files cannot be added here yet.'
          : errText(err, 'The upload failed. Please try again.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const recheck = async () => {
    if (!waiting) return;
    setBusy(true);
    try {
      const f = await api<FileDto>(`/files/${waiting.file.id}`);
      await attach(f, waiting.kind, waiting.access);
    } catch (err) {
      setMessage({ tone: 'danger', text: errText(err) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!removing) return;
    setRemoveBusy(true);
    try {
      await api(`/campaigns/${campaign.id}/assets/${removing.id}`, { method: 'DELETE' });
      setMessage({
        tone: RE_REVIEW.has(campaign.status) ? 'info' : 'success',
        text: RE_REVIEW.has(campaign.status)
          ? `${removing.file.name} was removed. The campaign went back to review because its files changed.`
          : `${removing.file.name} was removed.`,
      });
      setRemoving(null);
      await refresh();
    } catch (err) {
      setRemoving(null);
      setMessage({ tone: 'danger', text: errText(err, 'The file could not be removed.') });
    } finally {
      setRemoveBusy(false);
    }
  };

  const assets = q.data ?? [];
  return (
    <div className="flex flex-col gap-4">
      {canEdit ? (
        <Card>
          <form onSubmit={upload} className="flex flex-col gap-4" noValidate>
            <h3 className="text-base font-semibold text-fg">Add a file</h3>
            {RE_REVIEW.has(campaign.status) && (
              <Alert tone="warning">
                This campaign is approved. Adding or removing a file sends it back to review, and it
                cannot be published until it is approved again.
              </Alert>
            )}
            <p className="text-xs text-fg-muted">
              PNG, JPEG, WebP, PDF or MP4, up to 10 MB. Every file is checked for malware before
              anyone can download it.
            </p>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="flex flex-col gap-1.5 md:col-span-3">
                <Label htmlFor={fileId}>File</Label>
                <input
                  id={fileId}
                  ref={inputRef}
                  type="file"
                  accept={ACCEPT}
                  className="min-h-11 max-w-full text-sm text-fg file:mr-3 file:min-h-11 file:rounded-control file:border file:border-line-control file:bg-surface file:px-3 file:text-sm file:font-semibold file:text-fg"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={kindId}>Type of file</Label>
                <Select
                  id={kindId}
                  className={TAP}
                  value={kind}
                  onChange={(e) => setKind(e.target.value)}
                >
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {ASSET_KIND_LABEL[k]}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={accessId}>Who can download it</Label>
                <Select
                  id={accessId}
                  className={TAP}
                  value={access}
                  onChange={(e) => setAccess(e.target.value as 'MEMBERS_ONLY' | 'PUBLIC')}
                >
                  <option value="MEMBERS_ONLY">Campaign members only</option>
                  <option value="PUBLIC">Anyone who can see the campaign</option>
                </Select>
              </div>
              <div className="flex items-end">
                <Button type="submit" className={`${TAP} w-full md:w-auto`} loading={busy}>
                  Upload and add
                </Button>
              </div>
            </div>
            {waiting && (
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  className={TAP}
                  loading={busy}
                  onClick={recheck}
                >
                  Check the scan again
                </Button>
              </div>
            )}
          </form>
        </Card>
      ) : (
        <p className="text-sm text-fg-secondary">
          {campaign.status === 'PENDING_REVIEW'
            ? 'Files cannot change while the campaign is in review.'
            : LOCKED.has(campaign.status)
              ? 'Files cannot change once a campaign has started or ended.'
              : 'Your role can view files but not add or remove them.'}
        </p>
      )}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}

      {q.isLoading ? (
        <Skeleton className="h-32 w-full" />
      ) : q.error ? (
        <LoadError what="the files" error={q.error} onRetry={() => q.refetch()} />
      ) : assets.length === 0 ? (
        <EmptyState
          title="No files yet"
          description="Add source material, a brand kit or example videos for creators."
          icon={<FileText className="size-8" />}
        />
      ) : (
        <ul aria-label="Campaign files" className="flex flex-col gap-2">
          {assets.map((a) => {
            const scan = SCAN[a.file.scanStatus] ?? {
              label: a.file.scanStatus,
              tone: 'neutral' as const,
            };
            const clean = a.file.scanStatus === 'clean';
            return (
              <li
                key={a.id}
                className="flex flex-col gap-2 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium break-all text-fg">{a.file.name}</p>
                  <p className="text-xs text-fg-secondary">
                    {ASSET_KIND_LABEL[a.kind] ?? a.kind} ·{' '}
                    {a.access === 'PUBLIC'
                      ? 'Visible to anyone who can see the campaign'
                      : 'Members only'}{' '}
                    · {fileSize(a.file.sizeBytes)} · Added {whenIst(a.createdAt)}
                  </p>
                  <Badge tone={scan.tone} className="mt-1 border border-line">
                    {scan.label}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                  {clean ? (
                    <a
                      href={`/api/v1/campaigns/${campaign.id}/assets/${a.id}/content`}
                      className={`${TAP} inline-flex items-center rounded-control border border-line-control bg-surface px-3 text-sm font-semibold text-fg hover:bg-surface-muted`}
                    >
                      Download<span className="sr-only"> {a.file.name}</span>
                    </a>
                  ) : (
                    <span className="text-xs text-fg-secondary">
                      Not downloadable until the scan passes
                    </span>
                  )}
                  {canEdit && (
                    <Button variant="ghost" className={TAP} onClick={() => setRemoving(a)}>
                      Remove<span className="sr-only"> {a.file.name}</span>
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Remove this file?"
        description={
          removing ? `${removing.file.name} will no longer be available to creators.` : undefined
        }
        footer={
          <>
            <Button variant="secondary" className={TAP} onClick={() => setRemoving(null)}>
              Keep file
            </Button>
            <Button variant="destructive" className={TAP} loading={removeBusy} onClick={remove}>
              Remove file
            </Button>
          </>
        }
      />
    </div>
  );
}
