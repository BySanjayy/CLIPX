'use client';

import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, Bookmark, BookmarkCheck, Star } from 'lucide-react';
import type { CampaignCardDto } from '@clipx/contracts';
import { Badge, PayoutBadge, SimulatedBadge, cn, useToast } from '@clipx/ui';
import { api } from '@/lib/api';
import {
  CONTENT_TYPE_LABEL,
  JOIN_STATUS_LABEL,
  PAYOUT_MODEL,
  formatDate,
  inr,
  platformList,
  relativeAge,
  rewardRateText,
} from './format';
import { errorText } from './hooks';

/** Decorative brand mark (initial). Brand logo URLs are external and are not loaded. */
export function BrandMark({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-light text-base font-bold text-primary-ink',
        className,
      )}
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  );
}

export const NOT_AVAILABLE = 'Not available yet';

/** Bookmark toggle (POST/DELETE /creators/me/bookmarks/:id). State is the server's. */
export function SaveToggle({
  campaignId,
  title,
  saved: initial,
  onChange,
  className,
}: {
  campaignId: string;
  title: string;
  saved: boolean;
  onChange?: (saved: boolean) => void;
  className?: string;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => setSaved(initial), [initial]);
  const toggle = async () => {
    const next = !saved;
    setSaved(next);
    setBusy(true);
    try {
      await api(`/creators/me/bookmarks/${campaignId}`, { method: next ? 'POST' : 'DELETE' });
      toast(next ? `Saved "${title}".` : `Removed "${title}" from saved.`, 'success');
      onChange?.(next);
      void qc.invalidateQueries({ queryKey: ['bookmark-ids'] });
      void qc.invalidateQueries({ queryKey: ['creator-dashboard'] });
    } catch (e) {
      setSaved(!next);
      toast(errorText(e, 'Could not update your saved campaigns.'), 'danger');
    } finally {
      setBusy(false);
    }
  };
  const Icon = saved ? BookmarkCheck : Bookmark;
  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={busy}
      aria-pressed={saved}
      aria-label={`Save ${title}`}
      className={cn(
        'relative z-10 inline-flex size-11 shrink-0 items-center justify-center rounded-control border border-line-control text-fg hover:bg-surface-muted disabled:opacity-60',
        saved && 'border-primary-ink text-primary-ink',
        className,
      )}
    >
      <Icon className="size-5" aria-hidden />
    </button>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="break-words text-sm font-medium text-fg">{children}</dd>
    </div>
  );
}

/** MS §10.3 campaign card. Every figure is from the API; Phase 3 figures say so. */
export function CampaignCard({
  card,
  href,
  showSave,
  onSavedChange,
  headingLevel = 'h3',
}: {
  card: CampaignCardDto;
  href: string;
  showSave: boolean;
  onSavedChange?: (saved: boolean) => void;
  headingLevel?: 'h2' | 'h3';
}) {
  const titleId = useId();
  const H = headingLevel;
  const rate = rewardRateText(card.rewardModel, card.rewardRate);
  const budget = inr(card.requestedBudgetMinor);
  const join = JOIN_STATUS_LABEL[card.joinStatus];
  const ends = formatDate(card.endsAt);
  const starts = formatDate(card.startsAt);
  const creators =
    card.maxCreators !== null
      ? `${card.memberCount.toLocaleString('en-IN')} of ${card.maxCreators.toLocaleString('en-IN')}`
      : card.memberCount.toLocaleString('en-IN');

  return (
    <article
      aria-labelledby={titleId}
      className="relative flex h-full flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <BrandMark name={card.brand.name} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-secondary">
            <span className="truncate">{card.brand.name}</span>
            {card.brand.verified && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                <BadgeCheck className="size-3.5" aria-hidden /> Verified brand
              </span>
            )}
          </p>
          <H id={titleId} className="mt-0.5 text-base font-semibold leading-snug text-fg">
            <Link
              href={href}
              className="break-words after:absolute after:inset-0 after:rounded-card after:content-[''] hover:underline"
            >
              {card.title}
            </Link>
          </H>
        </div>
        {showSave && (
          <SaveToggle
            campaignId={card.id}
            title={card.title}
            saved={card.saved}
            onChange={onSavedChange}
          />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {card.rewardModel && <PayoutBadge model={PAYOUT_MODEL[card.rewardModel]} />}
        <Badge tone={join.tone}>{join.label}</Badge>
        {card.featured && (
          <Badge tone="gold">
            <Star className="size-3" aria-hidden /> Featured
          </Badge>
        )}
        {card.category && <Badge>{card.category.name}</Badge>}
        {card.contentType && <Badge>{CONTENT_TYPE_LABEL[card.contentType]}</Badge>}
      </div>

      {card.shortDescription && (
        <p className="line-clamp-2 text-sm text-fg-secondary">{card.shortDescription}</p>
      )}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Fact label="Reward rate">{rate ?? 'Not set'}</Fact>
        <Fact label="Requested budget">{budget ?? 'Not set'}</Fact>
        <Fact label="Platforms">{platformList(card.platforms) ?? 'Not set'}</Fact>
        <Fact label="Creators joined">{creators}</Fact>
        <Fact label={ends ? 'Ends' : 'Starts'}>{ends ?? starts ?? 'No fixed dates'}</Fact>
        <Fact label="Rewarded so far">
          <span className="font-normal text-fg-muted">
            {card.stats.rewardedMinor === null ? NOT_AVAILABLE : inr(card.stats.rewardedMinor)}
          </span>
        </Fact>
      </dl>

      {card.funding.status === 'simulated_funded' && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-fg">
          <span>
            Simulated funding: <strong>{inr(card.funding.simulatedAmountMinor)}</strong>
          </span>
          <SimulatedBadge />
        </div>
      )}

      <p className="mt-auto text-xs text-fg-muted">
        Created {relativeAge(card.createdAt)}
        {' · '}Remaining budget: {NOT_AVAILABLE.toLowerCase()} (needs reward tracking)
      </p>
    </article>
  );
}
