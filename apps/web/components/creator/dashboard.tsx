'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, LifeBuoy } from 'lucide-react';
import type { Platform } from '@clipx/contracts';
import { Alert, Badge, Button, Card, EmptyState, Progress, Skeleton, StatTile } from '@clipx/ui';
import { api, ApiError } from '@/lib/api';
import { CONTENT_TYPE_LABEL, formatDate, platformList } from '@/components/marketplace/format';
import { errorText } from '@/components/marketplace/hooks';
import { useMe } from '../use-me';

/** GET /creators/me/dashboard (apps/api/src/modules/creators/dashboard.ts). */
interface CreatorDashboardDto {
  onboarding: {
    completed: boolean;
    completedAt: string | null;
    currentStep: number;
    canFinish: boolean;
  };
  activeCampaigns: { count: number };
  applications: { pending: number };
  bookmarks: { count: number };
  notifications: { unread: number };
  socialConnections: { status: 'available_later' | 'simulated' };
  recommendedCampaigns: {
    id: string;
    slug: string;
    title: string;
    shortDescription: string | null;
    contentType: keyof typeof CONTENT_TYPE_LABEL | null;
    category: { slug: string; name: string } | null;
    platforms: Platform[];
    brand: { name: string } | null;
    organizationName: string;
    endsAt: string | null;
    matchedOn: string[];
  }[];
  recommendationBasis: 'preferences' | 'preferences_not_set';
  accountVerification: { requiredToBrowse: boolean };
  financialOverview: null;
  performanceOverview: null;
  availability: Record<string, string>;
}

const MATCH_LABEL: Record<string, string> = {
  category: 'category',
  content_type: 'content type',
  platform: 'platform',
  language: 'language',
};

const PHASE3_NOTE = 'Arrives with reward tracking';

/** MS §13 financial overview: separate figures, never one spendable balance. */
const FINANCIAL = [
  'Lifetime rewards',
  'Estimated rewards',
  'Pending rewards',
  'Rewards on hold',
  'Available earnings',
  'Withdrawals processing',
  'Withdrawn earnings',
];
const PERFORMANCE = [
  'Content submitted',
  'Approved content',
  'Rejected content',
  'Pending review',
  'Eligible verified views',
  'Average earnings per post',
];

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-semibold text-fg">{title}</h2>
        {description && <p className="text-sm text-fg-secondary">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** /creator home (MS §13, non-financial sections from real rows; Phase 3 sections say so). */
export function CreatorDashboard() {
  const me = useMe();
  const dash = useQuery({
    queryKey: ['creator-dashboard'],
    queryFn: () => api<CreatorDashboardDto>('/creators/me/dashboard'),
    retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 1,
  });
  const name = me.data?.displayName?.split(' ')[0];

  if (dash.error instanceof ApiError && dash.error.code === 'PERMISSION_DENIED') {
    return (
      <div className="flex max-w-3xl flex-col gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Creator home</h1>
        <Alert tone="info">
          This account does not have a creator workspace. Switch workspace from the top bar.
        </Alert>
      </div>
    );
  }

  const d = dash.data;
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">
            {name ? `Welcome, ${name}` : 'Creator home'}
          </h1>
          <p className="mt-1 text-sm text-fg-secondary">
            Your campaigns, applications and suggestions in one place.
          </p>
        </div>
        <Button asChild className="h-11">
          <Link href="/creator/discover">
            Discover campaigns <ArrowRight className="size-4" aria-hidden />
          </Link>
        </Button>
      </div>

      {dash.isLoading && (
        <div aria-busy="true" className="flex flex-col gap-4">
          <span className="sr-only">Loading your dashboard</span>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-40" />
        </div>
      )}
      {dash.error && (
        <Alert tone="danger" className="flex flex-col items-start gap-3">
          {errorText(dash.error, 'Your dashboard could not be loaded.')}
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11"
            onClick={() => void dash.refetch()}
          >
            Try again
          </Button>
        </Alert>
      )}

      {d && (
        <>
          {!d.onboarding.completed && (
            <Card className="flex flex-col gap-3 border-l-4 border-l-primary">
              <h2 className="text-base font-semibold text-fg">Finish setting up your profile</h2>
              <p className="text-sm text-fg-secondary">
                A complete profile and preferences give you better campaign suggestions. You are on
                step {d.onboarding.currentStep} of 5. You can keep browsing in the meantime.
              </p>
              <Progress
                value={Math.max(0, d.onboarding.currentStep - 1)}
                max={5}
                label="Profile setup progress"
              />
              <Button asChild variant="secondary" className="h-11 self-start">
                <Link href="/onboarding">Continue setup</Link>
              </Button>
            </Card>
          )}

          <Section title="At a glance">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Link href="/creator/campaigns" className="rounded-card hover:opacity-90">
                <StatTile label="Active campaigns" value={d.activeCampaigns.count} />
              </Link>
              <Link href="/creator/applications" className="rounded-card hover:opacity-90">
                <StatTile label="Pending applications" value={d.applications.pending} />
              </Link>
              <Link href="/creator/discover?saved=true" className="rounded-card hover:opacity-90">
                <StatTile label="Saved campaigns" value={d.bookmarks.count} />
              </Link>
              <Link href="/creator/notifications" className="rounded-card hover:opacity-90">
                <StatTile label="Unread notifications" value={d.notifications.unread} />
              </Link>
            </div>
          </Section>

          {d.socialConnections.status === 'available_later' ? (
            <Alert tone="info">
              Platform connections launch with social integrations. Until then you can browse and
              save campaigns; joining needs a connected account.{' '}
              <Link
                href="/creator/settings/preferences#platform-connections"
                className="font-medium text-primary-ink underline underline-offset-4"
              >
                Connection settings
              </Link>
            </Alert>
          ) : (
            <Alert tone="warning">
              You are using a simulated platform connection (test environment only). It holds no
              account data.
            </Alert>
          )}

          <Section
            title="Recommended for you"
            description="Live campaigns matched to your preferences and still open."
          >
            {d.recommendedCampaigns.length === 0 ? (
              <EmptyState
                title={
                  d.recommendationBasis === 'preferences_not_set'
                    ? 'Tell us what you make'
                    : 'No matches right now'
                }
                description={
                  d.recommendationBasis === 'preferences_not_set'
                    ? 'Set your campaign preferences to get suggestions.'
                    : 'No live campaign matches your preferences at the moment.'
                }
                action={
                  <Button asChild variant="secondary" className="h-11">
                    <Link
                      href={
                        d.recommendationBasis === 'preferences_not_set'
                          ? '/creator/settings/preferences'
                          : '/creator/discover'
                      }
                    >
                      {d.recommendationBasis === 'preferences_not_set'
                        ? 'Set preferences'
                        : 'Browse all campaigns'}
                    </Link>
                  </Button>
                }
              />
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {d.recommendedCampaigns.map((r) => (
                  <li key={r.id}>
                    <Card className="flex h-full flex-col gap-2 p-4">
                      <p className="text-sm text-fg-secondary">
                        {r.brand?.name ?? r.organizationName}
                      </p>
                      <h3 className="text-base font-semibold text-fg">
                        <Link href={`/creator/campaigns/${r.id}`} className="hover:underline">
                          {r.title}
                        </Link>
                      </h3>
                      {r.shortDescription && (
                        <p className="line-clamp-2 text-sm text-fg-secondary">
                          {r.shortDescription}
                        </p>
                      )}
                      <div className="mt-auto flex flex-wrap gap-2 pt-1">
                        {r.category && <Badge>{r.category.name}</Badge>}
                        {r.contentType && <Badge>{CONTENT_TYPE_LABEL[r.contentType]}</Badge>}
                        {r.platforms.length > 0 && <Badge>{platformList(r.platforms)}</Badge>}
                      </div>
                      <p className="text-xs text-fg-muted">
                        Matches your {r.matchedOn.map((m) => MATCH_LABEL[m] ?? m).join(', ')}
                        {r.endsAt ? ` · Ends ${formatDate(r.endsAt)}` : ''}
                      </p>
                    </Card>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title="Earnings"
            description="Rewards are calculated from verified views once tracking launches. Each figure is shown separately; there is no single balance."
          >
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {FINANCIAL.map((label) => (
                <StatTile
                  key={label}
                  label={label}
                  value={d.financialOverview}
                  note={PHASE3_NOTE}
                />
              ))}
            </div>
          </Section>

          <Section
            title="Performance"
            description="Submissions and view tracking open with social integrations."
          >
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatTile label="Active campaigns" value={d.activeCampaigns.count} />
              {PERFORMANCE.map((label) => (
                <StatTile
                  key={label}
                  label={label}
                  value={d.performanceOverview}
                  note={PHASE3_NOTE}
                />
              ))}
            </div>
          </Section>

          <Section title="Account and help">
            <Card className="flex flex-col gap-3 p-4">
              {!d.accountVerification.requiredToBrowse && (
                <p className="text-sm text-fg">
                  No identity or bank details are needed to browse or join campaigns. We will ask
                  only when you need them for payouts.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="secondary" size="sm" className="min-h-11">
                  <Link href="/creator/profile">Edit profile</Link>
                </Button>
                <Button asChild variant="secondary" size="sm" className="min-h-11">
                  <Link href="/creator/settings/preferences">Preferences</Link>
                </Button>
                <Button asChild variant="ghost" size="sm" className="min-h-11">
                  <Link href="/creator/support">
                    <LifeBuoy className="size-4" aria-hidden /> Get help
                  </Link>
                </Button>
              </div>
            </Card>
          </Section>
        </>
      )}
    </div>
  );
}
