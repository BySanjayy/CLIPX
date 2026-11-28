'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Badge,
  Breadcrumbs,
  Card,
  Skeleton,
  StatTile,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@clipx/ui';
import { api } from '@/lib/api';
import { ActivityTab, StatusTimeline } from './activity';
import { AssetsTab } from './assets';
import { BudgetCard, FundingCard } from './funding';
import { InvitationsTab } from './invitations';
import { LifecycleActions } from './lifecycle';
import { MembersTab } from './members';
import { CONTENT_TYPE_LABEL, REWARD_MODEL_LABEL, VISIBILITY_LABEL, whenIst } from './format';
import {
  ANALYTICS_PERMISSION,
  CampaignStatusBadge,
  LoadError,
  PageHeader,
  TAP,
  campaignCan,
  useCampaign,
} from './shared';
import { CampaignSummary } from './summary';
import type { CampaignDetail, RuleVersionDto } from './types';

const TABS = ['overview', 'creators', 'activity', 'files', 'invitations'] as const;
type Tab = (typeof TABS)[number];

function RuleVersions({ campaignId }: { campaignId: string }) {
  const q = useQuery({
    queryKey: ['campaign-rule-versions', campaignId],
    queryFn: () => api<RuleVersionDto[]>(`/campaigns/${campaignId}/rule-versions`),
  });
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold text-fg">Rule versions</h2>
      <p className="text-sm text-fg-secondary">
        Publishing freezes the rules creators accept. Creators keep the version they joined under.
      </p>
      {q.isLoading ? (
        <Skeleton className="h-12 w-full" />
      ) : q.error ? (
        <p className="text-sm text-fg-secondary">Rule versions could not be loaded.</p>
      ) : (q.data ?? []).length === 0 ? (
        <p className="text-sm text-fg-secondary">No rule version yet. One is created on publish.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {q.data!.map((v) => (
            <li key={v.id} className="text-fg">
              <span className="font-medium">Version {v.versionNumber}</span> ·{' '}
              {REWARD_MODEL_LABEL[v.rewardModel]} · {CONTENT_TYPE_LABEL[v.contentType]} ·{' '}
              {VISIBILITY_LABEL[v.visibility]} · {whenIst(v.createdAt)}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** /brand/campaigns/[id]: overview, lifecycle actions, funding, members, activity, files. */
export function CampaignDetailScreen({ id }: { id: string }) {
  const q = useCampaign(id);
  const router = useRouter();
  const params = useSearchParams();
  const raw = params.get('tab');
  const tab: Tab = (TABS as readonly string[]).includes(raw ?? '') ? (raw as Tab) : 'overview';

  if (q.isLoading) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <span className="sr-only">Loading the campaign</span>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (q.error || !q.data) {
    return <LoadError what="this campaign" error={q.error} onRetry={() => q.refetch()} />;
  }
  const c: CampaignDetail = q.data;
  const showInvitations =
    c.visibility === 'PRIVATE' && campaignCan(c, 'campaign:invitations:manage');
  // D-035: the activity trail needs analytics:read; the overview explains why it is missing.
  const showActivity = campaignCan(c, ANALYTICS_PERMISSION);
  const tabs = TABS.filter(
    (t) => (t !== 'invitations' || showInvitations) && (t !== 'activity' || showActivity),
  );
  const active = tabs.includes(tab) ? tab : 'overview';
  const setTab = (t: string) =>
    router.replace(
      t === 'overview' ? `/brand/campaigns/${id}` : `/brand/campaigns/${id}?tab=${t}`,
      {
        scroll: false,
      },
    );

  const label: Record<Tab, string> = {
    overview: 'Overview',
    creators: 'Creators',
    activity: 'Activity',
    files: 'Files',
    invitations: 'Invitations',
  };

  return (
    <div className="flex flex-col gap-6">
      <Breadcrumbs items={[{ label: 'Campaigns', href: '/brand/campaigns' }, { label: c.title }]} />
      <PageHeader
        title={c.title}
        badges={
          <>
            <CampaignStatusBadge status={c.status} />
            <Badge className="border border-line">{VISIBILITY_LABEL[c.visibility]}</Badge>
            {c.brand && <span className="text-sm text-fg-secondary">Brand: {c.brand.name}</span>}
          </>
        }
        description={c.shortDescription ?? undefined}
        actions={
          c.visibility === 'APPLICATION_ONLY' ? (
            <Link
              href={`/brand/campaigns/${id}/applications`}
              className={`${TAP} inline-flex items-center rounded-control border border-line-control bg-surface px-4 text-sm font-semibold text-fg hover:bg-surface-muted`}
            >
              Review applications
            </Link>
          ) : null
        }
      />
      <LifecycleActions campaign={c} />

      <Tabs value={active} onValueChange={setTab}>
        <TabsList aria-label="Campaign sections" className="flex flex-wrap">
          {tabs.map((t) => (
            <TabsTrigger key={t} value={t} className={TAP}>
              {label[t]}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="overview" className="mt-6 flex flex-col gap-6">
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <StatusTimeline campaign={c} />
            <div className="flex flex-col gap-6">
              <FundingCard campaign={c} />
              <BudgetCard campaign={c} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-4">
            <StatTile
              label="Active creators"
              value={c.stats.activeCreators.toLocaleString('en-IN')}
            />
            <StatTile label="Views" value={c.stats.views} note="Arrives with content tracking" />
            <StatTile
              label="Submitted for review"
              value={whenIst(c.submittedForReviewAt) ?? 'Not yet'}
            />
            <StatTile label="Reviewed" value={whenIst(c.reviewedAt) ?? 'Not yet'} />
          </div>
          <RuleVersions campaignId={c.id} />
          <section aria-labelledby="campaign-details-heading" className="flex flex-col gap-3">
            <h2 id="campaign-details-heading" className="text-lg font-semibold text-fg">
              Campaign details
            </h2>
            <CampaignSummary campaign={c} />
          </section>
        </TabsContent>
        <TabsContent value="creators" className="mt-6">
          <MembersTab campaign={c} />
        </TabsContent>
        {showActivity && (
          <TabsContent value="activity" className="mt-6">
            <ActivityTab campaignId={c.id} />
          </TabsContent>
        )}
        <TabsContent value="files" className="mt-6">
          <AssetsTab campaign={c} />
        </TabsContent>
        {showInvitations && (
          <TabsContent value="invitations" className="mt-6">
            <InvitationsTab campaign={c} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
