'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { DiscoveryResultDto, FeaturedPlacementDto } from '@clipx/contracts';
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  Field,
  Input,
  Skeleton,
  Switch,
  useToast,
  type BadgeTone,
  type Column,
} from '@clipx/ui';
import { api } from '@/lib/api';
import {
  CampaignStatusBadge,
  LoadError,
  PageHeader,
  TAP,
  UUID_RE,
  errText,
  useActiveOrg,
  when,
} from '../brand/common';
import { ReasonField, apiReasonError, reasonError } from './reason';
import { NotAuthorised, ignoreCancel, useRecentAuth } from './reauth';

function placementState(p: FeaturedPlacementDto): { label: string; tone: BadgeTone } {
  if (p.removedAt) return { label: 'Removed', tone: 'neutral' };
  if (p.live) return { label: 'Live', tone: 'success' };
  if (new Date(p.startsAt) > new Date()) return { label: 'Scheduled', tone: 'info' };
  return { label: 'Ended', tone: 'neutral' };
}

/** datetime-local value (device time zone) to an ISO timestamp, or undefined when empty. */
const toIso = (v: string) => (v ? new Date(v).toISOString() : undefined);

export function FeaturedScreen() {
  const org = useActiveOrg();
  if (org.loading) return <Skeleton className="h-64" />;
  if (!org.canPlatform('admin:featured:manage'))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Featured placements" />
        <NotAuthorised what="manage featured placements" />
      </div>
    );
  return <Featured />;
}

function Featured() {
  const qc = useQueryClient();
  const toast = useToast();
  const { withRecentAuth, dialog } = useRecentAuth();
  const [showRemoved, setShowRemoved] = useState(false);
  const list = useQuery({
    queryKey: ['admin-featured', showRemoved],
    queryFn: () =>
      api<FeaturedPlacementDto[]>(
        `/admin/featured-placements?include=${showRemoved ? 'all' : 'live'}`,
      ),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-featured'] });

  // ── Add form ──
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState<string | null>(null);
  const [campaignId, setCampaignId] = useState('');
  const [chosenTitle, setChosenTitle] = useState<string | null>(null);
  const [sortOrder, setSortOrder] = useState('0');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const results = useQuery({
    queryKey: ['admin-featured-search', query],
    queryFn: () =>
      api<DiscoveryResultDto>(`/campaigns?limit=10&search=${encodeURIComponent(query ?? '')}`),
    enabled: query !== null,
  });
  const add = useMutation({
    mutationFn: () =>
      withRecentAuth(() =>
        api<FeaturedPlacementDto>('/admin/featured-placements', {
          method: 'POST',
          body: {
            campaignId: campaignId.trim().toLowerCase(),
            sortOrder: Number(sortOrder),
            ...(startsAt ? { startsAt: toIso(startsAt) } : {}),
            ...(endsAt ? { endsAt: toIso(endsAt) } : {}),
            reason: reason.trim(),
          },
        }),
      ),
    onSuccess: (p) => {
      toast(`"${p.campaign.title}" is now featured.`, 'success');
      setCampaignId('');
      setChosenTitle(null);
      setStartsAt('');
      setEndsAt('');
      setReason('');
      void refresh();
      void qc.invalidateQueries({ queryKey: ['admin-featured-search'] });
    },
    onError: (e) => {
      if (ignoreCancel(e)) return;
      const r = apiReasonError(e);
      if (r) setErrors((v) => ({ ...v, reason: r }));
      setFormError(errText(e, 'Could not add the placement.'));
    },
  });

  // ── Remove ──
  const [removing, setRemoving] = useState<FeaturedPlacementDto | null>(null);
  const [removeReason, setRemoveReason] = useState('');
  const [removeReasonError, setRemoveReasonError] = useState<string | undefined>();
  const startRemoving = (p: FeaturedPlacementDto) => {
    setRemoveReason('');
    setRemoveReasonError(undefined);
    setRemoving(p);
  };
  const remove = useMutation({
    // DELETE carries the reason in its JSON body (MS §38).
    mutationFn: (v: { placement: FeaturedPlacementDto; reason: string }) =>
      withRecentAuth(() =>
        api<FeaturedPlacementDto>(`/admin/featured-placements/${v.placement.id}`, {
          method: 'DELETE',
          body: { reason: v.reason },
        }),
      ),
    onSuccess: (p) => {
      setRemoving(null);
      toast(`"${p.campaign.title}" is no longer featured.`, 'success');
      void refresh();
    },
    onError: (e) => {
      if (ignoreCancel(e)) return;
      const r = apiReasonError(e);
      if (r) {
        // Keep the dialog open so the reason can be corrected.
        setRemoveReasonError(r);
        return;
      }
      setRemoving(null);
      toast(errText(e, 'Could not remove the placement.'), 'danger');
    },
  });
  const confirmRemove = () => {
    if (!removing) return;
    const invalid = reasonError(removeReason);
    setRemoveReasonError(invalid);
    if (!invalid) remove.mutate({ placement: removing, reason: removeReason.trim() });
  };

  const validate = () => {
    const v: Record<string, string> = {};
    if (!UUID_RE.test(campaignId.trim())) v.campaignId = 'Choose a campaign or paste its ID.';
    const n = Number(sortOrder);
    if (!Number.isInteger(n) || n < 0 || n > 10_000)
      v.sortOrder = 'Use a whole number from 0 to 10000.';
    if (startsAt && Number.isNaN(new Date(startsAt).getTime())) v.startsAt = 'Enter a valid date.';
    if (endsAt) {
      const end = new Date(endsAt);
      if (Number.isNaN(end.getTime()) || end <= new Date()) v.endsAt = 'Must be in the future.';
      else if (startsAt && end <= new Date(startsAt)) v.endsAt = 'Must be after the start.';
    }
    const r = reasonError(reason);
    if (r) v.reason = r;
    return v;
  };

  const columns: Column<FeaturedPlacementDto>[] = [
    {
      key: 'campaign',
      header: 'Campaign',
      cell: (p) => (
        <span className="break-words">
          <span className="font-medium text-fg">{p.campaign.title}</span>
          <span className="block text-xs text-fg-muted">{p.campaign.brandName}</span>
        </span>
      ),
    },
    {
      key: 'cstatus',
      header: 'Campaign status',
      cell: (p) => <CampaignStatusBadge status={p.campaign.status} />,
    },
    {
      key: 'placement',
      header: 'Placement',
      cell: (p) => {
        const s = placementState(p);
        return <Badge tone={s.tone}>{s.label}</Badge>;
      },
    },
    { key: 'order', header: 'Order', cell: (p) => p.sortOrder },
    {
      key: 'window',
      header: 'Shown',
      cell: (p) => (
        <span className="text-xs text-fg-secondary">
          From {when(p.startsAt)}
          <span className="block">{p.endsAt ? `Until ${when(p.endsAt)}` : 'No end date'}</span>
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      cell: (p) =>
        p.removedAt ? (
          <span className="text-xs text-fg-muted">Removed {when(p.removedAt)}</span>
        ) : (
          <Button
            variant="ghost"
            className={TAP}
            onClick={() => startRemoving(p)}
            aria-label={`Remove featured placement for ${p.campaign.title}`}
          >
            Remove
          </Button>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Featured placements"
        description="Campaigns shown in the Featured section of Discover. Placements are chosen by the CLIPX team and are never paid."
      />

      <Card>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setFormError(null);
            const v = validate();
            setErrors(v);
            if (Object.keys(v).length === 0) add.mutate();
          }}
        >
          <h2 className="text-lg font-semibold text-fg">Add a placement</h2>
          <p className="text-sm text-fg-secondary">
            Only active campaigns that are not private can be featured, and not campaigns of an
            organization you belong to. Adding needs a reason, and your password if you have not
            confirmed it in the last few minutes.
          </p>
          {formError && <Alert tone="danger">{formError}</Alert>}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0 flex-1">
              <Field
                id="featured-search"
                label="Find an active campaign"
                hint="Searches campaign titles in Discover."
              >
                {(p) => (
                  <Input
                    {...p}
                    className="h-11"
                    type="search"
                    maxLength={100}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        setQuery(search.trim());
                      }
                    }}
                  />
                )}
              </Field>
            </div>
            <Button
              type="button"
              variant="secondary"
              className={TAP}
              loading={results.isFetching}
              onClick={() => setQuery(search.trim())}
            >
              Search
            </Button>
          </div>
          <p role="status" className="sr-only">
            {results.data
              ? `${results.data.items.length} ${results.data.items.length === 1 ? 'campaign' : 'campaigns'} found`
              : ''}
          </p>
          {query !== null && (
            <div className="flex flex-col gap-2">
              {results.error && (
                <Alert tone="danger">{errText(results.error, 'Search failed.')}</Alert>
              )}
              {results.data && results.data.items.length === 0 && (
                <p className="text-sm text-fg-secondary">No active campaigns match.</p>
              )}
              {results.data && results.data.items.length > 0 && (
                <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
                  {results.data.items.map((c) => (
                    <li
                      key={c.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    >
                      <span className="min-w-0 text-sm break-words">
                        <span className="font-medium text-fg">{c.title}</span>
                        <span className="block text-xs text-fg-muted">
                          {c.brand.name}
                          {c.featured ? ' · already featured' : ''}
                        </span>
                      </span>
                      <Button
                        type="button"
                        variant="secondary"
                        className={TAP}
                        onClick={() => {
                          setCampaignId(c.id);
                          setChosenTitle(c.title);
                        }}
                        aria-label={`Use this campaign: ${c.title}`}
                      >
                        Use this campaign
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <Field
              id="featured-campaign-id"
              label="Campaign ID"
              hint={
                chosenTitle
                  ? `Chosen: ${chosenTitle}`
                  : 'Filled in when you choose a campaign above.'
              }
              error={errors.campaignId}
            >
              {(p) => (
                <Input
                  {...p}
                  className="h-11 font-mono"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={campaignId}
                  onChange={(e) => {
                    setCampaignId(e.target.value);
                    setChosenTitle(null);
                  }}
                />
              )}
            </Field>
            <Field
              id="featured-order"
              label="Display order"
              hint="Lower numbers are shown first."
              error={errors.sortOrder}
            >
              {(p) => (
                <Input
                  {...p}
                  className="h-11"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={10000}
                  step={1}
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value)}
                />
              )}
            </Field>
            <Field
              id="featured-starts"
              label="Start (optional)"
              hint="Leave empty to start now. Your device's time zone."
              error={errors.startsAt}
            >
              {(p) => (
                <Input
                  {...p}
                  className="h-11"
                  type="datetime-local"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                />
              )}
            </Field>
            <Field
              id="featured-ends"
              label="End (optional)"
              hint="Leave empty to keep it featured until removed."
              error={errors.endsAt}
            >
              {(p) => (
                <Input
                  {...p}
                  className="h-11"
                  type="datetime-local"
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                />
              )}
            </Field>
          </div>
          <ReasonField
            id="featured-reason"
            label="Reason for featuring"
            hint="Required. Recorded in the audit log, not shown in Discover."
            value={reason}
            onChange={setReason}
            error={errors.reason}
          />
          <div>
            <Button type="submit" className={TAP} loading={add.isPending}>
              Add placement
            </Button>
          </div>
        </form>
      </Card>

      <section className="flex flex-col gap-3" aria-labelledby="placements-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="placements-heading" className="text-lg font-semibold text-fg">
            {showRemoved ? 'All placements' : 'Current placements'}
          </h2>
          <label className="flex min-h-11 items-center gap-2 text-sm text-fg-secondary">
            <Switch
              checked={showRemoved}
              onCheckedChange={setShowRemoved}
              label="Show removed placements"
            />
            Show removed
          </label>
        </div>
        {list.isLoading && <Skeleton className="h-32" />}
        {list.error && (
          <LoadError
            what="featured placements"
            error={list.error}
            onRetry={() => void list.refetch()}
          />
        )}
        {list.data && (
          <DataTable
            caption="Featured placements"
            columns={columns}
            rows={list.data}
            rowKey={(p) => p.id}
            empty="No featured placements yet."
          />
        )}
      </section>

      <Dialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={removing ? `Stop featuring "${removing.campaign.title}"?` : ''}
        description="The campaign leaves the Featured section of Discover straight away. The placement stays in the history."
        footer={
          <>
            <Button variant="secondary" className={TAP} onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              className={TAP}
              loading={remove.isPending}
              onClick={confirmRemove}
            >
              Remove placement
            </Button>
          </>
        }
      >
        <ReasonField
          id="featured-remove-reason"
          label="Reason for removing"
          value={removeReason}
          onChange={setRemoveReason}
          error={removeReasonError}
        />
      </Dialog>
      {dialog}
    </div>
  );
}
