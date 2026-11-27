'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { ApplicationDto, ApplicationStatus } from '@clipx/contracts';
import { Alert, Badge, Button, Dialog, EmptyState, Skeleton, useToast } from '@clipx/ui';
import { api, apiWithMeta } from '@/lib/api';
import {
  APPLICATION_STATUS_LABEL,
  PLATFORM_LABEL,
  formatDate,
} from '@/components/marketplace/format';
import { errorText } from '@/components/marketplace/hooks';
import { StatusFilter } from './status-filter';

type Filter = ApplicationStatus | 'ALL';

function WithdrawButton({ app }: { app: ApplicationDto }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const withdraw = useMutation({
    mutationFn: () =>
      api<ApplicationDto>(`/applications/${app.id}/withdraw`, {
        method: 'POST',
        body: { expectedVersion: app.version },
      }),
    onSuccess: async () => {
      setOpen(false);
      toast(`Application to ${app.campaign.title} withdrawn.`, 'success');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['my-applications'] }),
        qc.invalidateQueries({ queryKey: ['membership', app.campaignId] }),
        qc.invalidateQueries({ queryKey: ['creator-dashboard'] }),
      ]);
    },
  });
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        className="min-h-11"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Withdraw
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Withdraw this application?"
        description={`The brand behind ${app.campaign.title} will no longer review it. You can apply again later while the campaign is open.`}
        footer={
          <>
            <Button variant="ghost" className="h-11" onClick={() => setOpen(false)}>
              Keep application
            </Button>
            <Button
              variant="destructive"
              className="h-11"
              loading={withdraw.isPending}
              onClick={() => withdraw.mutate()}
            >
              Withdraw application
            </Button>
          </>
        }
      >
        {withdraw.error ? (
          <Alert tone="danger">
            {errorText(withdraw.error, 'The application could not be withdrawn.')}
          </Alert>
        ) : (
          <p className="text-sm text-fg-secondary">This cannot be undone.</p>
        )}
      </Dialog>
    </>
  );
}

/** /creator/applications: GET /creators/me/applications, withdraw while pending (A4). */
export function MyApplications() {
  const [status, setStatus] = useState<Filter>('ALL');
  const list = useInfiniteQuery({
    queryKey: ['my-applications', status],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: '20' });
      if (status !== 'ALL') q.set('status', status);
      if (pageParam) q.set('cursor', pageParam);
      return apiWithMeta<ApplicationDto[]>(`/creators/me/applications?${q.toString()}`);
    },
    getNextPageParam: (last) => last.meta?.pagination?.nextCursor ?? null,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">My applications</h1>
        <p className="mt-1 text-sm text-fg-secondary">
          Campaigns that need an application before you can join. Accepted applications become
          memberships under{' '}
          <Link
            href="/creator/campaigns"
            className="font-medium text-primary-ink underline underline-offset-4"
          >
            My campaigns
          </Link>
          .
        </p>
      </div>
      <StatusFilter<Filter>
        label="Show applications"
        value={status}
        onChange={setStatus}
        options={[
          { value: 'ALL', label: 'All' },
          { value: 'PENDING', label: 'Pending' },
          { value: 'ACCEPTED', label: 'Accepted' },
          { value: 'DECLINED', label: 'Declined' },
          { value: 'WITHDRAWN', label: 'Withdrawn' },
          { value: 'EXPIRED', label: 'Expired' },
        ]}
      />
      <div aria-live="polite" className="sr-only">
        {list.isLoading ? 'Loading applications' : `${rows.length} applications shown`}
      </div>
      {list.isLoading && (
        <div aria-busy="true" className="flex flex-col gap-3">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      )}
      {list.error && (
        <Alert tone="danger" className="flex flex-col items-start gap-3">
          {errorText(list.error, 'Your applications could not be loaded.')}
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
          title="No applications"
          description={
            status === 'ALL'
              ? 'When a campaign asks for an application, the ones you send appear here.'
              : 'No applications with this status.'
          }
          action={
            <Button asChild className="h-11">
              <Link href="/creator/discover">Discover campaigns</Link>
            </Button>
          }
        />
      )}
      <ul className="flex flex-col gap-3">
        {rows.map((a) => {
          const st = APPLICATION_STATUS_LABEL[a.status];
          return (
            <li key={a.id} className="rounded-card border border-line bg-surface p-4 sm:p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-fg-secondary">{a.campaign.brandName}</p>
                  <h2 className="mt-0.5 break-words text-base font-semibold text-fg">
                    <Link href={`/creator/campaigns/${a.campaignId}`} className="hover:underline">
                      {a.campaign.title}
                    </Link>
                  </h2>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Badge tone={st.tone}>{st.label}</Badge>
                  </div>
                  <p className="mt-2 text-xs text-fg-muted">
                    Sent {formatDate(a.createdAt)}
                    {a.decidedAt ? ` · Decided ${formatDate(a.decidedAt)}` : ''}
                    {a.status === 'PENDING' && a.expiresAt
                      ? ` · Expires ${formatDate(a.expiresAt)}`
                      : ''}
                  </p>
                  {a.status === 'DECLINED' && a.declineReason && (
                    <p className="mt-2 text-sm text-fg">Reason from the brand: {a.declineReason}</p>
                  )}
                </div>
                {a.status === 'PENDING' && (
                  <div className="shrink-0">
                    <WithdrawButton app={a} />
                  </div>
                )}
              </div>
              <details className="mt-3 text-sm">
                <summary className="flex min-h-11 cursor-pointer items-center font-medium text-fg">
                  What you sent
                </summary>
                <div className="flex flex-col gap-2 pb-1 text-fg-secondary">
                  <p className="whitespace-pre-line break-words">{a.message}</p>
                  {a.relevantPlatform && <p>Platform: {PLATFORM_LABEL[a.relevantPlatform]}</p>}
                  {a.experience && (
                    <p className="whitespace-pre-line break-words">Experience: {a.experience}</p>
                  )}
                  {a.portfolioUrls.length > 0 && (
                    <ul className="list-inside list-disc">
                      {a.portfolioUrls.map((u) => (
                        <li key={u} className="break-all">
                          {u}
                        </li>
                      ))}
                    </ul>
                  )}
                  {a.answers.map((x, i) => (
                    <p key={i} className="break-words">
                      <span className="font-medium text-fg">{x.question}</span>
                      <br />
                      {x.answer}
                    </p>
                  ))}
                </div>
              </details>
            </li>
          );
        })}
      </ul>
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
