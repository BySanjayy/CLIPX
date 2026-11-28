'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import {
  APPLICATION_STATUSES,
  type ApplicationDto,
  type ApplicationStatus,
} from '@clipx/contracts';
import {
  Alert,
  Badge,
  Breadcrumbs,
  Button,
  Card,
  CursorPagination,
  Dialog,
  EmptyState,
  Field,
  Label,
  Select,
  Skeleton,
  Textarea,
  useToast,
  type BadgeTone,
} from '@clipx/ui';
import { api, apiWithMeta, ApiError } from '@/lib/api';
import {
  CampaignStatusBadge,
  LoadError,
  PageHeader,
  TAP,
  errText,
  firstPage,
  human,
  nextPage,
  prevPage,
  safeHttpUrl,
  useActiveOrg,
  when,
  type CursorState,
} from './common';
import { creatorListsKey, useCreatorLists } from './creator-lists';

interface CampaignHead {
  id: string;
  title: string;
  status: string;
  visibility: string;
  organizationId?: string;
  brand: { name: string } | null;
}

const PAGE_SIZE = 20;

/** Errors a decision returns when the applicant fails a join check (MS §17) at accept time. */
const JOIN_CHECK_CODES = new Set([
  'CAMPAIGN_NOT_ACTIVE',
  'CAMPAIGN_NOT_FUNDED',
  'CAMPAIGN_BUDGET_EXHAUSTED',
  'CREATOR_NOT_ELIGIBLE',
  'SOCIAL_ACCOUNT_NOT_CONNECTED',
  'UNSUPPORTED_PLATFORM',
  'ALREADY_JOINED',
]);

const APP_TONE: Record<ApplicationStatus, BadgeTone> = {
  PENDING: 'info',
  ACCEPTED: 'success',
  DECLINED: 'danger',
  WITHDRAWN: 'neutral',
  EXPIRED: 'neutral',
};

const creatorName = (c: ApplicationDto['creator']) =>
  c.displayName ?? (c.handle ? `@${c.handle}` : 'Creator');

/** Review applications for one campaign (STATE_MACHINES §2 A2/A3). */
export function ApplicationReview({ campaignId }: { campaignId: string }) {
  const org = useActiveOrg();
  const filterId = useId();
  const [status, setStatus] = useState<ApplicationStatus | ''>('PENDING');
  const [page, setPage] = useState<CursorState>(firstPage);
  const campaign = useQuery({
    queryKey: ['campaign', campaignId],
    queryFn: () => api<CampaignHead>(`/campaigns/${campaignId}`),
  });
  const apps = useQuery({
    queryKey: ['campaign-applications', campaignId, status, page.cursor],
    queryFn: () =>
      apiWithMeta<ApplicationDto[]>(
        `/campaigns/${campaignId}/applications?limit=${PAGE_SIZE}${status ? `&status=${status}` : ''}${
          page.cursor ? `&cursor=${encodeURIComponent(page.cursor)}` : ''
        }`,
      ),
  });
  // Lists belong to the active organization; offer them only on that organization's campaigns.
  const listsUsable =
    !!org.orgId && campaign.data?.organizationId === org.orgId && org.can('creators:lists:manage');
  const lists = useCreatorLists(listsUsable ? org.orgId : null);

  const title = campaign.data?.title ?? 'Campaign';
  const nextCursor = apps.data?.meta?.pagination?.nextCursor ?? null;
  const rows = apps.data?.data ?? [];

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <Breadcrumbs
        items={[
          { label: 'Campaigns', href: '/brand/campaigns' },
          { label: title, href: `/brand/campaigns/${campaignId}` },
          { label: 'Applications' },
        ]}
      />
      <PageHeader
        title={`Applications: ${title}`}
        description="Accepting adds the creator to the campaign straight away, after the same join checks a creator passes when joining. Declining is final for this application."
      />
      {campaign.data && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-fg-secondary">
          <CampaignStatusBadge status={campaign.data.status} />
          <span>Visibility: {human(campaign.data.visibility)}</span>
          {campaign.data.brand && <span>· Brand: {campaign.data.brand.name}</span>}
        </p>
      )}
      {campaign.error && !(campaign.error instanceof ApiError && campaign.error.status === 404) && (
        <Alert tone="warning">
          <p>Campaign details could not be loaded.</p>
          <Button
            variant="secondary"
            size="sm"
            className={`${TAP} mt-2`}
            onClick={() => void campaign.refetch()}
          >
            Try again
          </Button>
        </Alert>
      )}

      <div className="flex max-w-xs flex-col gap-1.5">
        <Label htmlFor={filterId}>Show</Label>
        <Select
          id={filterId}
          className="h-11"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value as ApplicationStatus | '');
            setPage(firstPage);
          }}
        >
          {APPLICATION_STATUSES.map((s) => (
            <option key={s} value={s}>
              {human(s)}
            </option>
          ))}
          <option value="">All applications</option>
        </Select>
      </div>

      <div aria-busy={apps.isFetching} className="flex flex-col gap-4">
        {apps.isLoading && (
          <>
            <span className="sr-only">Loading applications</span>
            <Skeleton className="h-40" />
          </>
        )}
        {apps.error && (
          <LoadError
            what="applications for this campaign"
            error={apps.error}
            onRetry={() => void apps.refetch()}
          />
        )}
        {apps.data && rows.length === 0 && (
          <EmptyState
            title={
              status ? `No ${human(status).toLowerCase()} applications` : 'No applications yet'
            }
            description={
              status === 'PENDING'
                ? 'New applications appear here. Only application-only campaigns take applications.'
                : 'Try another filter.'
            }
          />
        )}
        {rows.length > 0 && (
          <ul className="flex flex-col gap-4">
            {rows.map((a) => (
              <li key={a.id}>
                <ApplicationCard
                  app={a}
                  lists={listsUsable ? (lists.data ?? []) : []}
                  orgId={org.orgId}
                  ownApplication={!!org.me && a.creator.id === org.me.id}
                  onReload={() => void apps.refetch()}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
      {(page.stack.length > 0 || nextCursor) && (
        <CursorPagination
          label="Applications pages"
          hasPrevious={page.stack.length > 0}
          hasNext={!!nextCursor}
          onPrevious={() => setPage(prevPage)}
          onNext={() => nextCursor && setPage((p) => nextPage(p, nextCursor))}
        />
      )}
      <p className="text-sm">
        <Link
          href={`/brand/campaigns/${campaignId}`}
          className="inline-flex min-h-11 items-center font-semibold text-primary-ink underline-offset-4 hover:underline"
        >
          Back to the campaign
        </Link>
      </p>
    </div>
  );
}

/** P-2 (D-036): a reviewer never decides their own application; the API answers 403. */
export const isOwnApplicationError = (e: unknown) =>
  e instanceof ApiError && e.status === 403 && e.details.reason === 'reviewer_is_applicant';

const OWN_APPLICATION_TEXT =
  'This is your own application. Another reviewer in the organization must accept or decline it.';

function DecisionError({ error, onReload }: { error: unknown; onReload: () => void }) {
  if (isOwnApplicationError(error)) {
    return <Alert tone="info">{OWN_APPLICATION_TEXT}</Alert>;
  }
  if (error instanceof ApiError && JOIN_CHECK_CODES.has(error.code)) {
    return (
      <Alert tone="danger">
        <p className="font-semibold">This creator cannot be accepted right now.</p>
        <p>{error.message}</p>
        <p className="mt-1 text-fg-secondary">
          The application stays pending. You can decline it, or try again once the issue is
          resolved.
        </p>
      </Alert>
    );
  }
  if (error instanceof ApiError && error.code === 'CONFLICT') {
    return (
      <Alert tone="warning">
        <p>{error.message}</p>
        <Button variant="secondary" size="sm" className={`${TAP} mt-2`} onClick={onReload}>
          Reload applications
        </Button>
      </Alert>
    );
  }
  return <Alert tone="danger">{errText(error, 'Could not save the decision.')}</Alert>;
}

function ApplicationCard({
  app,
  lists,
  orgId,
  ownApplication,
  onReload,
}: {
  app: ApplicationDto;
  lists: { id: string; name: string }[];
  orgId: string | null;
  /** The applicant is the signed-in reviewer: no decision controls (P-2). */
  ownApplication: boolean;
  onReload: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const uid = useId();
  const [declineOpen, setDeclineOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [listId, setListId] = useState('');
  const name = creatorName(app.creator);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['campaign-applications', app.campaignId] });
  };
  const decide = useMutation({
    mutationFn: (accept: boolean) =>
      api<ApplicationDto>(`/applications/${app.id}/${accept ? 'accept' : 'decline'}`, {
        method: 'POST',
        body: {
          expectedVersion: app.version,
          ...(!accept && reason.trim() ? { reason: reason.trim() } : {}),
        },
      }),
    onSuccess: (_a, accept) => {
      setDeclineOpen(false);
      setReason('');
      toast(
        accept
          ? `${name} was accepted and is now a member of the campaign.`
          : `The application from ${name} was declined.`,
        'success',
      );
      refresh();
    },
    onError: () => setDeclineOpen(false),
  });
  const save = useMutation({
    mutationFn: () =>
      api(`/organizations/${orgId}/creator-lists/${listId}/items`, {
        method: 'POST',
        body: { creatorId: app.creator.id },
      }),
    onSuccess: () => {
      const list = lists.find((l) => l.id === listId);
      toast(`${name} saved to "${list?.name ?? 'the list'}".`, 'success');
      void qc.invalidateQueries({ queryKey: creatorListsKey(orgId) });
    },
    onError: (e) => toast(errText(e, 'Could not save the creator to the list.'), 'danger'),
  });

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold break-words text-fg">{name}</h2>
          {app.creator.handle && app.creator.displayName && (
            <p className="text-xs break-all text-fg-secondary">@{app.creator.handle}</p>
          )}
          <p className="text-xs text-fg-muted">Applied {when(app.createdAt)}</p>
        </div>
        <Badge tone={APP_TONE[app.status]}>
          <span className="sr-only">Application status: </span>
          {human(app.status)}
        </Badge>
      </div>

      <div className="flex flex-col gap-3 text-sm">
        <div>
          <h3 className="font-medium text-fg">Message</h3>
          <p className="break-words whitespace-pre-line text-fg-secondary">{app.message}</p>
        </div>
        {app.experience && (
          <div>
            <h3 className="font-medium text-fg">Experience</h3>
            <p className="break-words whitespace-pre-line text-fg-secondary">{app.experience}</p>
          </div>
        )}
        {app.relevantPlatform && (
          <p className="text-fg-secondary">
            <span className="font-medium text-fg">Main platform:</span>{' '}
            {human(app.relevantPlatform)}
          </p>
        )}
        {app.portfolioUrls.length > 0 && (
          <div>
            <h3 className="font-medium text-fg">Portfolio</h3>
            <ul className="flex flex-col">
              {app.portfolioUrls.map((u) => {
                const safe = safeHttpUrl(u);
                return (
                  <li key={u} className="break-all">
                    {safe ? (
                      <a
                        href={safe}
                        target="_blank"
                        rel="noopener noreferrer nofollow ugc"
                        className="inline-flex min-h-11 items-center text-primary-ink underline-offset-4 hover:underline"
                      >
                        {safe}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : (
                      <span className="text-fg-secondary">{u}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {app.answers.length > 0 && (
          <div>
            <h3 className="font-medium text-fg">Answers</h3>
            <dl className="mt-1 flex flex-col gap-2">
              {app.answers.map((x, i) => (
                <div key={i}>
                  <dt className="text-fg">{x.question}</dt>
                  <dd className="break-words whitespace-pre-line text-fg-secondary">{x.answer}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {app.status === 'PENDING' && app.expiresAt && (
          <p className="text-xs text-fg-muted">Expires {when(app.expiresAt)}</p>
        )}
        {app.decidedAt && (
          <p className="text-xs text-fg-muted">
            {human(app.status)} {when(app.decidedAt)}
          </p>
        )}
        {app.status === 'DECLINED' && app.declineReason && (
          <p className="text-fg-secondary">
            <span className="font-medium text-fg">Reason given:</span> {app.declineReason}
          </p>
        )}
      </div>

      {decide.error && <DecisionError error={decide.error} onReload={onReload} />}

      <div className="flex flex-wrap items-end justify-between gap-3">
        {app.status === 'PENDING' && ownApplication ? (
          <p className="max-w-md text-sm text-fg-secondary" data-testid="own-application-note">
            {OWN_APPLICATION_TEXT}
          </p>
        ) : app.status === 'PENDING' ? (
          <div className="flex flex-wrap gap-2">
            <Button
              className={TAP}
              loading={decide.isPending && decide.variables === true}
              disabled={decide.isPending}
              onClick={() => decide.mutate(true)}
              aria-label={`Accept application from ${name}`}
            >
              Accept
            </Button>
            <Button
              variant="secondary"
              className={TAP}
              disabled={decide.isPending}
              onClick={() => {
                decide.reset();
                setDeclineOpen(true);
              }}
              aria-label={`Decline application from ${name}`}
            >
              Decline
            </Button>
          </div>
        ) : (
          <span />
        )}
        {lists.length > 0 && (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (listId) save.mutate();
            }}
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${uid}-list`}>Save creator to a list</Label>
              <Select
                id={`${uid}-list`}
                className="h-11"
                value={listId}
                onChange={(e) => setListId(e.target.value)}
              >
                <option value="">Choose a list</option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </div>
            <Button
              type="submit"
              variant="secondary"
              className={TAP}
              disabled={!listId}
              loading={save.isPending}
            >
              Save
            </Button>
          </form>
        )}
      </div>

      <Dialog
        open={declineOpen}
        onClose={() => setDeclineOpen(false)}
        title={`Decline the application from ${name}?`}
        description="The creator is told the application was declined. This cannot be undone, but they can apply again later."
        footer={
          <>
            <Button variant="secondary" className={TAP} onClick={() => setDeclineOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              className={TAP}
              loading={decide.isPending}
              onClick={() => decide.mutate(false)}
            >
              Decline application
            </Button>
          </>
        }
      >
        <Field
          id={`${uid}-reason`}
          label="Reason (optional)"
          hint="The creator can see this. Up to 500 characters."
        >
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      </Dialog>
    </Card>
  );
}
