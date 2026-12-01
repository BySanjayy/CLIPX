'use client';

import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { CampaignCardDto } from '@clipx/contracts';
import { Alert, Badge, Button, EmptyState, PayoutBadge, Skeleton } from '@clipx/ui';
import { apiWithMeta } from '@/lib/api';
import {
  PAYOUT_MODEL,
  formatDate,
  platformList,
  rewardRateText,
} from '@/components/marketplace/format';
import { errorText } from '@/components/marketplace/hooks';
import { when } from '@/components/brand/common';
import { invitationCampaignHref } from '@/lib/links';

/**
 * GET /creators/me/invitations (R-1, D-036): pending ASSIGNED invitations addressed to the
 * signed-in creator. The campaign is a discovery-card summary; fields beyond id and title are
 * read defensively so a smaller summary still renders.
 */
export interface CreatorInvitationView {
  id: string;
  type: 'ASSIGNED';
  status: 'PENDING';
  expiresAt: string | null;
  createdAt: string;
  campaign: Pick<CampaignCardDto, 'id' | 'slug' | 'title'> &
    Partial<
      Pick<
        CampaignCardDto,
        | 'brand'
        | 'shortDescription'
        | 'rewardModel'
        | 'rewardRate'
        | 'platforms'
        | 'startsAt'
        | 'endsAt'
      >
    >;
}

const PAGE_SIZE = 20;

/** /creator/invitations: private campaigns a brand invited this creator to. */
export function MyInvitations() {
  const list = useInfiniteQuery({
    queryKey: ['my-invitations'],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (pageParam) q.set('cursor', pageParam);
      return apiWithMeta<CreatorInvitationView[]>(`/creators/me/invitations?${q.toString()}`);
    },
    getNextPageParam: (last) => last.meta?.pagination?.nextCursor ?? null,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Invitations</h1>
        <p className="mt-1 text-sm text-fg-secondary">
          Brands can invite you to private campaigns that are not listed in Discover. An invitation
          appears here once its campaign is live. Open a campaign to read its rules, then accept the
          invitation to join. Campaigns you have joined are under{' '}
          <Link
            href="/creator/campaigns"
            className="font-medium text-primary-ink underline underline-offset-4"
          >
            My campaigns
          </Link>
          .
        </p>
      </div>
      <div aria-live="polite" className="sr-only">
        {list.isLoading ? 'Loading invitations' : `${rows.length} invitations shown`}
      </div>
      {list.isLoading && (
        <div aria-busy="true" className="flex flex-col gap-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      )}
      {list.error && (
        <Alert tone="danger" className="flex flex-col items-start gap-3">
          {errorText(list.error, 'Your invitations could not be loaded.')}
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11"
            onClick={() => void list.refetch()}
          >
            Try again
          </Button>
        </Alert>
      )}
      {!list.isLoading && !list.error && rows.length === 0 && (
        <EmptyState
          title="No invitations"
          description="When a brand invites you to a private campaign, the invitation appears here and in your notifications once the campaign is live."
          action={
            <Button asChild className="h-11">
              <Link href="/creator/discover">Discover campaigns</Link>
            </Button>
          }
        />
      )}
      {rows.length > 0 && (
        <ul className="flex flex-col gap-3" aria-label="Pending invitations">
          {rows.map((inv) => (
            <li key={inv.id}>
              <InvitationRow inv={inv} />
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <Button
          variant="secondary"
          className="h-11 self-center"
          loading={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Load more
        </Button>
      )}
    </div>
  );
}

function InvitationRow({ inv }: { inv: CreatorInvitationView }) {
  const c = inv.campaign;
  const href = invitationCampaignHref(c.id);
  const rate = c.rewardModel && c.rewardRate ? rewardRateText(c.rewardModel, c.rewardRate) : null;
  const platforms = c.platforms ? platformList(c.platforms) : null;
  const expired = !!inv.expiresAt && new Date(inv.expiresAt).getTime() <= Date.now();
  return (
    <article
      className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5"
      aria-labelledby={`inv-${inv.id}`}
    >
      <div className="min-w-0 flex-1">
        {c.brand?.name && <p className="text-sm text-fg-secondary">{c.brand.name}</p>}
        <h2 id={`inv-${inv.id}`} className="mt-0.5 break-words text-base font-semibold text-fg">
          {c.title}
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Badge tone={expired ? 'neutral' : 'info'}>
            {expired ? 'Invitation expired' : 'Invitation pending'}
          </Badge>
          {c.rewardModel && <PayoutBadge model={PAYOUT_MODEL[c.rewardModel]} />}
        </div>
        {c.shortDescription && (
          <p className="mt-2 line-clamp-2 text-sm text-fg-secondary">{c.shortDescription}</p>
        )}
        <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-sm min-[480px]:grid-cols-2">
          {rate && (
            <div>
              <dt className="text-xs text-fg-muted">Reward rate</dt>
              <dd className="text-fg">{rate}</dd>
            </div>
          )}
          {platforms && (
            <div>
              <dt className="text-xs text-fg-muted">Platforms</dt>
              <dd className="text-fg">{platforms}</dd>
            </div>
          )}
          <div>
            <dt className="text-xs text-fg-muted">Invited</dt>
            <dd className="text-fg">{formatDate(inv.createdAt) ?? 'Not recorded'}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">{expired ? 'Expired' : 'Expires'}</dt>
            <dd className="text-fg" data-testid="invitation-expiry">
              {inv.expiresAt ? when(inv.expiresAt) : 'No expiry date'}
            </dd>
          </div>
        </dl>
      </div>
      <div className="shrink-0">
        <Button asChild className="min-h-11">
          <Link href={href} aria-label={`Open campaign: ${c.title}`}>
            Open campaign
          </Link>
        </Button>
      </div>
    </article>
  );
}
