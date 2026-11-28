'use client';

import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { BadgeCheck, Download, ExternalLink, Flag } from 'lucide-react';
import { SIMULATED_CONNECTION_LABEL, type JoinedVia } from '@clipx/contracts';
import {
  Accordion,
  AccordionItem,
  Alert,
  Badge,
  Breadcrumbs,
  Button,
  Container,
  Dialog,
  Field,
  PayoutBadge,
  SimulatedBadge,
  Skeleton,
  Textarea,
  cn,
  useToast,
} from '@clipx/ui';
import { api, ApiError, idempotencyKey } from '@/lib/api';
import { BrandMark, NOT_AVAILABLE, SaveToggle } from './campaign-card';
import {
  CAMPAIGN_STATUS_LABEL,
  CONTENT_TYPE_LABEL,
  JOIN_STATUS_LABEL,
  PAYOUT_MODEL,
  REWARD_MODEL_LABEL,
  VISIBILITY_LABEL,
  countryName,
  duration,
  formatDate,
  inr,
  platformList,
  rewardRateText,
} from './format';
import { errorText } from './hooks';
import {
  ActionNotice,
  LeaveCampaignButton,
  PrimaryAction,
  useCampaignAction,
  type CampaignAction,
} from './join-action';
import type { CampaignAssetView, CampaignDetailView } from './types';

type Variant = 'public' | 'creator';

const JOINED_VIA_LABEL: Record<JoinedVia, string> = {
  OPEN_JOIN: 'open join',
  APPLICATION: 'accepted application',
  INVITATION: 'invitation',
};

// ───── reward rule readers (rules are validated per model server-side; paise strings) ─────
type Rules = Record<string, unknown> | null;
const money = (r: Rules, k: string) => (typeof r?.[k] === 'string' ? inr(r[k] as string) : null);
const int = (r: Rules, k: string) =>
  typeof r?.[k] === 'number' ? (r[k] as number).toLocaleString('en-IN') : null;
const text = (r: Rules, k: string) => (typeof r?.[k] === 'string' ? (r[k] as string) : null);

function rateOf(c: CampaignDetailView): string | null {
  return rewardRateText(c.rewardModel, {
    ratePerThousandViewsMinor: text(c.rewardRules, 'ratePerThousandViewsMinor'),
    amountPerPostMinor: text(c.rewardRules, 'amountPerPostMinor'),
    cycleAmountMinor: text(c.rewardRules, 'cycleAmountMinor'),
  });
}

function Section({
  title,
  children,
  id,
}: {
  title: string;
  children: React.ReactNode;
  id?: string;
}) {
  const hid = useId();
  return (
    <section
      id={id}
      aria-labelledby={hid}
      className="scroll-mt-24 rounded-card border border-line bg-surface p-4 sm:p-6"
    >
      <h2 id={hid} className="mb-4 text-lg font-semibold text-fg">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Definition list that skips empty values instead of inventing them. */
function Facts({ rows }: { rows: [string, React.ReactNode | null | undefined][] }) {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (!shown.length) return <p className="text-sm text-fg-secondary">Nothing specified.</p>;
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {shown.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs font-medium uppercase tracking-wide text-fg-muted">{k}</dt>
          <dd className="mt-1 whitespace-pre-line break-words text-sm text-fg">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const tags = (xs: string[]) =>
  xs.length ? (
    <span className="flex flex-wrap gap-1.5">
      {xs.map((x) => (
        <Badge key={x}>{x}</Badge>
      ))}
    </span>
  ) : null;

function RewardExplanation({ c }: { c: CampaignDetailView }) {
  const r = c.rewardRules;
  let summary: string;
  let rows: [string, string | null][] = [];
  switch (c.rewardModel) {
    case 'CPM':
      summary = `You earn ${money(r, 'ratePerThousandViewsMinor') ?? 'the set rate'} for every 1,000 eligible views your post gets during the tracking period.`;
      rows = [
        ['Rate per 1,000 eligible views', money(r, 'ratePerThousandViewsMinor')],
        ['Maximum per post', money(r, 'maximumPerSubmissionMinor')],
        ['Maximum per creator', money(r, 'perCreatorCapMinor')],
        ['Minimum eligible views', int(r, 'minimumEligibleViews')],
      ];
      break;
    case 'FIXED_PER_POST':
      summary = `You earn ${money(r, 'amountPerPostMinor') ?? 'a fixed amount'} for each post the brand approves.`;
      rows = [
        ['Amount per approved post', money(r, 'amountPerPostMinor')],
        ['Paid posts per creator', int(r, 'maxPaidPostsPerCreator')],
      ];
      break;
    case 'RETAINER':
      summary = `You earn ${money(r, 'cycleAmountMinor') ?? 'a set amount'} for each cycle in which you deliver the agreed posts.`;
      rows = [
        ['Amount per cycle', money(r, 'cycleAmountMinor')],
        ['Posts per cycle', int(r, 'deliverablesPerCycle')],
        ['Cycle length (days)', int(r, 'cycleLengthDays')],
      ];
      break;
    case 'REWARD_POOL':
      summary = 'The brand shares a reward pool between the top-ranked creators.';
      rows = [
        ['Number of winners', int(r, 'winnerCount')],
        ['How entries are ranked', text(r, 'rankingBasis')],
      ];
      break;
    default:
      summary = 'The brand has not set a reward model for this campaign yet.';
  }
  const s = c.schedule;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        {c.rewardModel && <PayoutBadge model={PAYOUT_MODEL[c.rewardModel]} />}
        {c.rewardModel && (
          <span className="text-sm text-fg-secondary">{REWARD_MODEL_LABEL[c.rewardModel]}</span>
        )}
      </div>
      <p className="text-sm text-fg">{summary}</p>
      <Facts rows={rows} />
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        <h3 className="text-sm font-semibold text-fg">Payout schedule</h3>
        <Facts
          rows={[
            [
              'View tracking period',
              s.trackingPeriodDays ? `${s.trackingPeriodDays} days after posting` : null,
            ],
            [
              'Review window before settlement',
              s.holdDurationDays !== null ? `${s.holdDurationDays} days` : null,
            ],
            [
              'Settlement interval',
              s.settlementIntervalDays ? `Every ${s.settlementIntervalDays} days` : null,
            ],
          ]}
        />
        <p className="text-sm text-fg-secondary">
          Rewards are worked out only from verified platform data, which arrives with social
          integrations. Nothing is paid out today.
        </p>
      </div>
      <div className="flex flex-col gap-2 border-t border-line pt-4">
        <h3 className="text-sm font-semibold text-fg">Fees and estimated net earnings</h3>
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-fg-muted">Platform fee</dt>
            <dd className="text-fg">Unconfigured</dd>
          </div>
          <div>
            <dt className="text-fg-muted">Taxes</dt>
            <dd className="text-fg">Unconfigured</dd>
          </div>
        </dl>
        <p className="text-sm text-fg-secondary">
          Fees and taxes are not configured yet, so no net earnings estimate is shown.
        </p>
      </div>
    </div>
  );
}

function Assets({ campaignId }: { campaignId: string }) {
  const assets = useQuery({
    queryKey: ['campaign-assets', campaignId],
    queryFn: () => api<CampaignAssetView[]>(`/campaigns/${campaignId}/assets`),
    retry: false,
  });
  if (assets.isLoading) return <Skeleton className="h-10" />;
  if (assets.error)
    return <p className="text-sm text-fg-secondary">Downloads could not be loaded.</p>;
  if (!assets.data?.length)
    return <p className="text-sm text-fg-secondary">No downloadable files are shared with you.</p>;
  return (
    <ul className="flex flex-col divide-y divide-line">
      {assets.data.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
          <span className="min-w-0 break-all text-sm text-fg">
            {a.file.name}
            <span className="ml-2 text-xs text-fg-muted">
              {Math.max(1, Math.round(a.file.sizeBytes / 1024)).toLocaleString('en-IN')} KB
            </span>
          </span>
          <a
            href={`/api/v1/campaigns/${campaignId}/assets/${a.id}/content`}
            download
            className="inline-flex min-h-11 items-center gap-2 rounded-control border border-line-control px-3 text-sm font-medium text-fg hover:bg-surface-muted"
          >
            <Download className="size-4" aria-hidden /> Download
            <span className="sr-only">{a.file.name}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

function ReportCampaign({
  campaign,
  signedIn,
}: {
  campaign: CampaignDetailView;
  signedIn: boolean;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [sent, setSent] = useState(false);
  const key = useRef<string | null>(null);
  const report = useMutation({
    mutationFn: () => {
      key.current ??= idempotencyKey();
      return api('/support/tickets', {
        method: 'POST',
        headers: { 'Idempotency-Key': key.current },
        body: {
          category: 'REPORT_CAMPAIGN',
          campaignId: campaign.id,
          subject: `Report: ${campaign.title}`.slice(0, 160),
          body: body.trim(),
        },
      });
    },
    onSuccess: () => {
      key.current = null;
      setSent(true);
      setOpen(false);
      toast('Report sent. Our support team will review it.', 'success');
    },
  });
  if (!signedIn) {
    return (
      <p className="text-sm text-fg-secondary">
        See something wrong with this campaign?{' '}
        <Link
          href={`/login?next=${encodeURIComponent(`/campaigns/${campaign.slug}`)}`}
          className="font-medium text-primary-ink underline underline-offset-4"
        >
          Log in to report it
        </Link>
        .
      </p>
    );
  }
  return (
    <div className="flex flex-col items-start gap-2">
      {sent ? (
        <p role="status" className="text-sm text-fg">
          Thanks. Your report is with support; follow it from your support page.
        </p>
      ) : (
        <Button
          variant="ghost"
          className="min-h-11"
          onClick={() => setOpen(true)}
          aria-haspopup="dialog"
        >
          <Flag className="size-4" aria-hidden /> Report this campaign
        </Button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Report this campaign"
        description="Tell us what is wrong, for example misleading rules or content that breaks the law. Reports go to the support team."
        footer={
          <>
            <Button variant="ghost" className="h-11" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              className="h-11"
              loading={report.isPending}
              disabled={!body.trim()}
              onClick={() => report.mutate()}
            >
              Send report
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {report.error && (
            <Alert tone="danger">{errorText(report.error, 'The report could not be sent.')}</Alert>
          )}
          <Field id={`report-${campaign.id}`} label="What is the problem?">
            {(p) => (
              <Textarea
                {...p}
                rows={4}
                maxLength={5000}
                value={body}
                onChange={(e) => {
                  key.current = null;
                  setBody(e.target.value);
                }}
              />
            )}
          </Field>
        </div>
      </Dialog>
    </div>
  );
}

function MembershipCard({ c, action }: { c: CampaignDetailView; action: CampaignAction }) {
  const m = action.membership.data?.membership;
  if (!m || m.status !== 'ACTIVE') return null;
  const active = c.activeRuleVersion;
  let rules: string;
  if (!m.acceptedRuleVersionId) rules = 'No rules version was recorded when you joined.';
  else if (active && active.id === m.acceptedRuleVersionId)
    rules = `You joined under rules version ${active.versionNumber}, published ${formatDate(active.createdAt)}. These rules stay attached to your membership.`;
  else
    rules = `You accepted an earlier rules version when you joined. The brand has since published version ${active?.versionNumber ?? 'a newer one'}; the version you accepted stays on record with your membership.`;
  return (
    <Section title="Your membership">
      <div className="flex flex-col gap-4">
        <Facts
          rows={[
            ['Joined', formatDate(m.joinedAt)],
            ['Joined through', JOINED_VIA_LABEL[m.joinedVia]],
          ]}
        />
        <p className="text-sm text-fg">{rules}</p>
        {m.platformConnection?.simulated && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-fg-secondary">
            Platform check at joining used a simulated connection.
            <SimulatedBadge label={SIMULATED_CONNECTION_LABEL} />
          </p>
        )}
        <div>
          <LeaveCampaignButton campaignId={c.id} title={c.title} />
        </div>
      </div>
    </Section>
  );
}

/**
 * Save toggle on the detail page. The detail and membership responses carry no `saved` flag,
 * so the state comes from the creator's first 100 bookmarks (saving is idempotent either way).
 */
function DetailSave({ c }: { c: CampaignDetailView }) {
  const saved = useQuery({
    queryKey: ['bookmark-ids'],
    queryFn: async () =>
      new Set(
        (await api<{ campaign: { id: string } }[]>('/creators/me/bookmarks?limit=100')).map(
          (b) => b.campaign.id,
        ),
      ),
  });
  if (saved.isLoading) return null;
  return <SaveToggle campaignId={c.id} title={c.title} saved={!!saved.data?.has(c.id)} />;
}

function Summary({
  c,
  action,
  variant,
}: {
  c: CampaignDetailView;
  action: CampaignAction;
  variant: Variant;
}) {
  const rate = rateOf(c);
  const budget = inr(c.budget.requestedRewardBudgetMinor);
  const f = c.budget.funding;
  const creators =
    c.maxCreators !== null
      ? `${c.stats.activeCreators.toLocaleString('en-IN')} of ${c.maxCreators.toLocaleString('en-IN')}`
      : c.stats.activeCreators.toLocaleString('en-IN');
  return (
    <div className="flex flex-col gap-5 rounded-card border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-base font-semibold text-fg">Campaign summary</h2>
        {action.viewer.isCreator && <DetailSave c={c} />}
      </div>
      <div className="flex flex-wrap gap-2">
        <Badge tone={c.status === 'ACTIVE' ? 'success' : 'neutral'}>
          {CAMPAIGN_STATUS_LABEL[c.status]}
        </Badge>
        <Badge>{VISIBILITY_LABEL[c.visibility]}</Badge>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-3 text-sm">
        <div className="col-span-2">
          <dt className="text-fg-muted">Reward</dt>
          <dd className="mt-1 flex flex-wrap items-center gap-2 font-semibold text-fg">
            {c.rewardModel && <PayoutBadge model={PAYOUT_MODEL[c.rewardModel]} />}
            <span>{rate ?? 'Not set'}</span>
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-fg-muted">Requested reward budget</dt>
          {c.budget.restricted ? (
            <dd className="text-fg-secondary">
              Budget and funding figures are visible to organization owners, admins and analysts.
            </dd>
          ) : (
            <>
              <dd className="font-semibold text-fg">{budget ?? 'Not set'}</dd>
              <dd className="text-xs text-fg-muted">
                Set by the brand. This is not confirmed funding.
              </dd>
            </>
          )}
        </div>
        {f?.status === 'simulated_funded' && (
          <div className="col-span-2">
            <dt className="text-fg-muted">Simulated funding</dt>
            <dd className="flex flex-wrap items-center gap-2 font-semibold text-fg">
              {inr(f.simulatedAmountMinor)} <SimulatedBadge />
            </dd>
          </div>
        )}
        <div>
          <dt className="text-fg-muted">Committed</dt>
          <dd className="text-fg-muted">{NOT_AVAILABLE}</dd>
        </div>
        <div>
          <dt className="text-fg-muted">Remaining</dt>
          <dd className="text-fg-muted">{NOT_AVAILABLE}</dd>
        </div>
        <div>
          <dt className="text-fg-muted">Creators joined</dt>
          <dd className="font-semibold text-fg">{creators}</dd>
        </div>
        <div>
          <dt className="text-fg-muted">Views</dt>
          <dd className="text-fg-muted">{NOT_AVAILABLE}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-fg-muted">Platforms</dt>
          <dd className="text-fg">{platformList(c.platforms) ?? 'Not set'}</dd>
        </div>
        <div>
          <dt className="text-fg-muted">Starts</dt>
          <dd className="text-fg">{formatDate(c.schedule.startsAt) ?? 'Already open'}</dd>
        </div>
        <div>
          <dt className="text-fg-muted">Ends</dt>
          <dd className="text-fg">{formatDate(c.schedule.endsAt) ?? 'No end date'}</dd>
        </div>
      </dl>
      <div className="hidden lg:block">
        <PrimaryAction campaign={c} action={action} />
      </div>
      <ActionNotice campaign={c} action={action} />
      {variant === 'public' && action.viewer.isCreator && (
        <Link
          href={`/creator/campaigns/${c.id}`}
          className="text-sm font-medium text-primary-ink underline underline-offset-4"
        >
          Open this campaign in your creator workspace
        </Link>
      )}
    </div>
  );
}

function NotAvailable({ variant }: { variant: Variant }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-card border border-dashed border-line-control bg-surface p-8">
      <p className="text-sm font-semibold uppercase tracking-wide text-fg-muted">404</p>
      <h1 className="text-2xl font-bold tracking-tight text-fg">Campaign not available</h1>
      <p className="max-w-xl text-sm text-fg-secondary">
        This campaign does not exist, is private, or is not open to the public right now. If you
        were invited, open the invitation link from your email.
      </p>
      <Button asChild className="h-11">
        <Link href={variant === 'creator' ? '/creator/discover' : '/discover'}>
          Browse live campaigns
        </Link>
      </Button>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-6">
      <span className="sr-only">Loading campaign</span>
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-9 w-3/4" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-40" />
          <Skeleton className="h-64" />
        </div>
        <Skeleton className="h-96" />
      </div>
    </div>
  );
}

function DetailBody({ c, variant }: { c: CampaignDetailView; variant: Variant }) {
  const action = useCampaignAction(c);
  const req = c.requirements;
  const s = c.schedule;
  const statusLabel =
    action.state === 'loading'
      ? 'Checking…'
      : action.state === 'check_failed'
        ? 'Eligibility not checked'
        : JOIN_STATUS_LABEL[action.state].label;
  const examples = req?.exampleVideoUrls ?? [];
  return (
    <div
      className={cn(
        'flex flex-col gap-6',
        variant === 'public' ? 'pb-36 lg:pb-0' : 'pb-24 lg:pb-0',
      )}
    >
      <Breadcrumbs
        items={[
          { label: 'Discover', href: variant === 'creator' ? '/creator/discover' : '/discover' },
          { label: c.title },
        ]}
      />
      <header className="flex items-start gap-4">
        <BrandMark name={c.brand?.name ?? c.title} className="size-12 text-lg" />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-secondary">
            {c.brand && <span>{c.brand.name}</span>}
            {c.brand?.verified && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                <BadgeCheck className="size-3.5" aria-hidden /> Verified brand
              </span>
            )}
          </p>
          <h1 className="mt-1 break-words text-2xl font-bold tracking-tight text-fg sm:text-3xl">
            {c.title}
          </h1>
          <div className="mt-3 flex flex-wrap gap-2">
            {c.category && <Badge>{c.category.name}</Badge>}
            {c.contentType && <Badge>{CONTENT_TYPE_LABEL[c.contentType]}</Badge>}
            {c.platforms.map((p) => (
              <Badge key={p}>{platformList([p])}</Badge>
            ))}
          </div>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_22rem]">
        <aside
          aria-label="Campaign summary and actions"
          className={cn(
            'lg:sticky lg:order-2 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto',
            variant === 'creator' ? 'lg:top-20' : 'lg:top-24',
          )}
        >
          <Summary c={c} action={action} variant={variant} />
        </aside>

        <div className="flex min-w-0 flex-col gap-6 lg:order-1">
          {variant === 'creator' && <MembershipCard c={c} action={action} />}
          <Section title="About this campaign">
            <div className="flex flex-col gap-3 text-sm text-fg">
              {c.shortDescription && <p className="font-medium">{c.shortDescription}</p>}
              {c.description ? (
                <p className="whitespace-pre-line break-words text-fg-secondary">{c.description}</p>
              ) : (
                !c.shortDescription && (
                  <p className="text-fg-secondary">The brand has not added a description.</p>
                )
              )}
              {c.objective && (
                <p>
                  <span className="font-semibold">Goal: </span>
                  {c.objective}
                </p>
              )}
            </div>
          </Section>

          <Section title="How rewards work">
            <RewardExplanation c={c} />
          </Section>

          <Section title="Content requirements">
            <Facts
              rows={[
                ['Content type', c.contentType ? CONTENT_TYPE_LABEL[c.contentType] : null],
                ['Format notes', c.customFormatNote ?? req?.contentFormat],
                [
                  'Video length',
                  req && (req.minDurationSeconds || req.maxDurationSeconds)
                    ? [
                        duration(req.minDurationSeconds) &&
                          `at least ${duration(req.minDurationSeconds)}`,
                        duration(req.maxDurationSeconds) &&
                          `at most ${duration(req.maxDurationSeconds)}`,
                      ]
                        .filter(Boolean)
                        .join(', ')
                    : null,
                ],
                ['Required hashtags', tags(req?.requiredHashtags ?? [])],
                ['Required mentions', tags(req?.requiredMentions ?? [])],
                ['Disclosure', req?.disclosureRequirements],
                ['Languages', req?.languages.length ? req.languages.join(', ') : null],
                ['Target audience', req?.targetAudience],
                ['How often to post', req?.submissionFrequency],
                [
                  'Posts per creator',
                  req?.maxSubmissionsPerCreator
                    ? `Up to ${req.maxSubmissionsPerCreator.toLocaleString('en-IN')}`
                    : null,
                ],
              ]}
            />
          </Section>

          <Section title="Who can join">
            <Facts
              rows={[
                ['Platforms', platformList(c.platforms)],
                [
                  'Regions',
                  req?.geoCountries.length
                    ? req.geoCountries.map(countryName).join(', ')
                    : 'No regional restriction',
                ],
                [
                  'Minimum followers',
                  req?.minFollowers
                    ? `${req.minFollowers.toLocaleString('en-IN')} (cannot be checked until social integrations launch)`
                    : null,
                ],
                ['Account requirements', req?.accountEligibility],
                [
                  'Creator places',
                  c.maxCreators !== null
                    ? `${c.maxCreators.toLocaleString('en-IN')} in total`
                    : 'No limit set',
                ],
                ['How to join', VISIBILITY_LABEL[c.visibility]],
              ]}
            />
          </Section>

          {(req?.contentRights || req?.prohibitedContent) && (
            <Section title="Rights and prohibited content">
              <Facts
                rows={[
                  ['Content rights', req?.contentRights],
                  ['Not allowed', req?.prohibitedContent],
                ]}
              />
            </Section>
          )}

          <Section title="Schedule">
            <Facts
              rows={[
                ['Starts', formatDate(s.startsAt) ?? 'Already open'],
                ['Ends', formatDate(s.endsAt) ?? 'No end date'],
                ['Submission deadline', formatDate(s.submissionDeadlineAt)],
                ['Brand review deadline', formatDate(s.reviewDeadlineAt)],
                [
                  'Tracking duration',
                  s.trackingPeriodDays ? `${s.trackingPeriodDays} days per post` : null,
                ],
              ]}
            />
          </Section>

          <Section title="Reference examples and source material">
            <div className="flex flex-col gap-4">
              {req?.sourceMaterialNote && (
                <p className="whitespace-pre-line break-words text-sm text-fg">
                  {req.sourceMaterialNote}
                </p>
              )}
              {examples.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {examples.map((u) => (
                    <li key={u}>
                      <a
                        href={u}
                        target="_blank"
                        rel="noopener noreferrer nofollow ugc"
                        className="inline-flex min-h-11 items-center gap-1.5 break-all text-sm font-medium text-primary-ink underline underline-offset-4"
                      >
                        {u}
                        <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                        <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              <div>
                <h3 className="mb-2 text-sm font-semibold text-fg">Downloads</h3>
                <Assets campaignId={c.id} />
              </div>
            </div>
          </Section>

          <Section title="Questions creators ask">
            <Accordion type="single" collapsible>
              <AccordionItem value="cost" title="Do I pay anything to join?">
                No. Joining or applying to a campaign is free for creators.
              </AccordionItem>
              <AccordionItem value="submit" title="When can I submit content?">
                Content submission opens when social integrations launch. Until then you can join or
                apply, save campaigns and read the rules.
              </AccordionItem>
              <AccordionItem value="rules" title="What if the rules change after I join?">
                The rules version you accepted when joining stays on record with your membership.
                Later versions apply to creators who join after they are published.
              </AccordionItem>
              <AccordionItem value="na" title="Why do some figures say “Not available yet”?">
                Amounts rewarded, remaining budget and views need verified tracking data. We show
                them once that data exists instead of estimating them.
              </AccordionItem>
            </Accordion>
          </Section>

          <ReportCampaign campaign={c} signedIn={!!action.viewer.user} />
        </div>
      </div>

      {/* Mobile bottom action area (REQ-10.12); the creator app's tab bar sits below it. */}
      <div
        className={cn(
          'fixed inset-x-0 z-20 border-t border-line bg-surface px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 lg:hidden',
          variant === 'creator' ? 'bottom-14' : 'bottom-0',
        )}
      >
        <div className="mx-auto flex max-w-page flex-col gap-2">
          <p className="truncate text-xs text-fg-secondary">
            <span className="font-semibold text-fg">{rateOf(c) ?? c.title}</span>
            {' · '}
            {statusLabel}
          </p>
          <PrimaryAction
            campaign={c}
            action={action}
            className="h-auto min-h-12 whitespace-normal py-2 text-center"
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Campaign detail (MS §10.4). Public: GET /campaigns/by-slug/:slug. Creator app:
 * GET /campaigns/:id. Private or unavailable campaigns are a 404 for the viewer.
 */
export function CampaignDetail(
  props: ({ slug: string; id?: never } | { id: string; slug?: never }) & { variant: Variant },
) {
  const path = props.slug
    ? `/campaigns/by-slug/${encodeURIComponent(props.slug)}`
    : `/campaigns/${encodeURIComponent(props.id!)}`;
  const q = useQuery({
    queryKey: ['campaign', path],
    queryFn: () => api<CampaignDetailView>(path),
    retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 1,
  });
  const notFound =
    q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 400);

  const content = q.isLoading ? (
    <DetailSkeleton />
  ) : notFound ? (
    <NotAvailable variant={props.variant} />
  ) : q.error || !q.data ? (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-fg">Campaign</h1>
      <Alert tone="danger" className="flex flex-col items-start gap-3">
        {errorText(q.error, 'The campaign could not be loaded.')}
        <Button size="sm" variant="secondary" className="min-h-11" onClick={() => void q.refetch()}>
          Try again
        </Button>
      </Alert>
    </div>
  ) : (
    <DetailBody c={q.data} variant={props.variant} />
  );

  return props.variant === 'public' ? (
    <Container className="py-8 sm:py-10">{content}</Container>
  ) : (
    content
  );
}
