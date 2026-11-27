'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import {
  CONTENT_TYPES,
  ENABLED_PLATFORMS,
  REWARD_MODELS,
  type CategoryDto,
  type DiscoveryResultDto,
} from '@clipx/contracts';
import {
  Alert,
  Button,
  Checkbox,
  Container,
  Dialog,
  EmptyState,
  Input,
  Label,
  Select,
  Skeleton,
} from '@clipx/ui';
import { apiWithMeta } from '@/lib/api';
import { CampaignCard } from './campaign-card';
import {
  DEFAULT_FILTERS,
  SORT_OPTIONS,
  activeFilterCount,
  budgetError,
  filtersToApiQuery,
  filtersToSearch,
  isDefault,
  parseFilters,
  type DiscoverFilters,
} from './filters';
import { CONTENT_TYPE_LABEL, PLATFORM_LABEL, REWARD_MODEL_LABEL } from './format';
import { errorText, useCategories, useViewer } from './hooks';

const PAGE_SIZE = 24;

/**
 * Local text value that is written to the URL after a pause (search, budgets). External URL
 * changes (reset, back/forward) flow back in; our own writes never clobber what is being typed.
 */
function useDebouncedParam(value: string, commit: (v: string) => void, delay: number) {
  const [local, setLocal] = useState(value);
  const pushed = useRef(value);
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => {
    if (value !== pushed.current) {
      pushed.current = value;
      setLocal(value);
    }
  }, [value]);
  useEffect(() => {
    if (local === pushed.current) return;
    const t = setTimeout(() => {
      pushed.current = local;
      commitRef.current(local);
    }, delay);
    return () => clearTimeout(t);
  }, [local, delay]);
  const flush = () => {
    if (local !== pushed.current) {
      pushed.current = local;
      commitRef.current(local);
    }
  };
  return [local, setLocal, flush] as const;
}

/** Whole rupees: digits only, no leading zeros, at most 13 digits. */
const digits = (v: string) =>
  v
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, 13);

interface PanelProps {
  filters: DiscoverFilters;
  update: (patch: Partial<DiscoverFilters>) => void;
  categories: CategoryDto[] | undefined;
  allowSaved: boolean;
  minBudget: string;
  maxBudget: string;
  setMinBudget: (v: string) => void;
  setMaxBudget: (v: string) => void;
  flushBudgets: () => void;
}

/** Filter controls; rendered in the desktop sidebar and inside the mobile drawer. */
function FilterPanel(p: PanelProps) {
  const id = useId();
  const f = p.filters;
  const rangeError = budgetError({ minBudget: p.minBudget, maxBudget: p.maxBudget });
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-category`}>Category</Label>
        <Select
          id={`${id}-category`}
          value={f.category}
          onChange={(e) => p.update({ category: e.target.value })}
          className="h-11"
        >
          <option value="">All categories</option>
          {p.categories?.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
          {f.category && p.categories && !p.categories.some((c) => c.slug === f.category) && (
            <option value={f.category}>{f.category}</option>
          )}
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-platform`}>Platform</Label>
        <Select
          id={`${id}-platform`}
          value={f.platform}
          onChange={(e) => p.update({ platform: e.target.value as DiscoverFilters['platform'] })}
          className="h-11"
        >
          <option value="">Any platform</option>
          {ENABLED_PLATFORMS.map((pl) => (
            <option key={pl} value={pl}>
              {PLATFORM_LABEL[pl]}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-type`}>Content type</Label>
        <Select
          id={`${id}-type`}
          value={f.contentType}
          onChange={(e) =>
            p.update({ contentType: e.target.value as DiscoverFilters['contentType'] })
          }
          className="h-11"
        >
          <option value="">Any content type</option>
          {CONTENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {CONTENT_TYPE_LABEL[t]}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-model`}>Payout model</Label>
        <Select
          id={`${id}-model`}
          value={f.rewardModel}
          onChange={(e) =>
            p.update({ rewardModel: e.target.value as DiscoverFilters['rewardModel'] })
          }
          className="h-11"
        >
          <option value="">Any payout model</option>
          {REWARD_MODELS.map((m) => (
            <option key={m} value={m}>
              {REWARD_MODEL_LABEL[m]}
            </option>
          ))}
        </Select>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-fg">Requested budget (₹)</legend>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-min`} className="text-xs font-normal text-fg-secondary">
              Minimum
            </Label>
            <Input
              id={`${id}-min`}
              inputMode="numeric"
              autoComplete="off"
              placeholder="No minimum"
              value={p.minBudget}
              onChange={(e) => p.setMinBudget(digits(e.target.value))}
              onBlur={p.flushBudgets}
              aria-invalid={rangeError ? true : undefined}
              aria-describedby={rangeError ? `${id}-budget-error` : `${id}-budget-hint`}
              className="h-11"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${id}-max`} className="text-xs font-normal text-fg-secondary">
              Maximum
            </Label>
            <Input
              id={`${id}-max`}
              inputMode="numeric"
              autoComplete="off"
              placeholder="No maximum"
              value={p.maxBudget}
              onChange={(e) => p.setMaxBudget(digits(e.target.value))}
              onBlur={p.flushBudgets}
              aria-invalid={rangeError ? true : undefined}
              aria-describedby={rangeError ? `${id}-budget-error` : `${id}-budget-hint`}
              className="h-11"
            />
          </div>
        </div>
        {rangeError ? (
          <p id={`${id}-budget-error`} role="alert" className="text-xs font-medium text-danger">
            {rangeError}
          </p>
        ) : (
          <p id={`${id}-budget-hint`} className="text-xs text-fg-muted">
            Whole rupees. This is the budget the brand requested, not confirmed funding.
          </p>
        )}
      </fieldset>
      <fieldset className="flex flex-col">
        <legend className="mb-1 text-sm font-medium text-fg">Show only</legend>
        <Checkbox
          label="Campaigns I can join now"
          checked={f.joinable}
          onChange={(e) => p.update({ joinable: e.target.checked })}
        />
        <Checkbox
          label="Featured campaigns"
          checked={f.featured}
          onChange={(e) => p.update({ featured: e.target.checked })}
        />
        {p.allowSaved && (
          <Checkbox
            label="My saved campaigns"
            checked={f.saved}
            onChange={(e) => p.update({ saved: e.target.checked })}
          />
        )}
      </fieldset>
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5">
      <div className="flex gap-3">
        <Skeleton className="size-10 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-3 w-24" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      </div>
      <Skeleton className="h-5 w-40" />
      <div className="grid grid-cols-2 gap-3">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    </div>
  );
}

/**
 * Discover marketplace (MS §10.2): public at /discover (light) and inside the creator app at
 * /creator/discover (dark, with saved campaigns). Filters live in the URL.
 */
export function DiscoverView({ variant }: { variant: 'public' | 'creator' }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const qc = useQueryClient();
  const viewer = useViewer();
  const categories = useCategories();
  const allowSaved = variant === 'creator';
  const filters = useMemo(() => parseFilters(params, { allowSaved }), [params, allowSaved]);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  // Latest requested filters until the URL catches up, so quick successive changes
  // (a select change while a search is debouncing) never overwrite each other.
  const pending = useRef<DiscoverFilters | null>(null);
  useEffect(() => {
    if (pending.current && filtersToSearch(pending.current) === filtersToSearch(filters)) {
      pending.current = null;
    }
  }, [filters]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const searchId = useId();
  const sortId = useId();
  const statusId = useId();

  const update = useCallback(
    (patch: Partial<DiscoverFilters>) => {
      const next = { ...(pending.current ?? filtersRef.current), ...patch };
      const qs = filtersToSearch(next);
      // Nothing to do when the URL already says this and no other change is in flight.
      if (!pending.current && qs === filtersToSearch(filtersRef.current)) return;
      pending.current = next;
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router],
  );
  const reset = () => {
    pending.current =
      !pending.current && isDefault(filtersRef.current) ? null : { ...DEFAULT_FILTERS };
    router.replace(pathname, { scroll: false });
  };

  const [search, setSearch, flushSearch] = useDebouncedParam(
    filters.search,
    (v) => update({ search: v }),
    400,
  );
  const [minBudget, setMinBudget, flushMin] = useDebouncedParam(
    filters.minBudget,
    (v) => update({ minBudget: v }),
    700,
  );
  const [maxBudget, setMaxBudget, flushMax] = useDebouncedParam(
    filters.maxBudget,
    (v) => update({ maxBudget: v }),
    700,
  );
  const flushBudgets = () => {
    flushMin();
    flushMax();
  };

  const apiQuery = filtersToApiQuery(filters, { limit: PAGE_SIZE });
  const results = useInfiniteQuery({
    queryKey: ['discover', variant, viewer.user?.id ?? 'anonymous', apiQuery],
    enabled: !viewer.loading,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      apiWithMeta<DiscoveryResultDto>(
        `/campaigns?${filtersToApiQuery(filters, { limit: PAGE_SIZE, cursor: pageParam })}`,
      ),
    getNextPageParam: (last) => last.meta?.pagination?.nextCursor ?? null,
  });

  const items = results.data?.pages.flatMap((p) => p.data.items) ?? [];
  const total = results.data?.pages[0]?.data.total ?? null;
  const loading = results.isLoading || viewer.loading;
  const filterCount = activeFilterCount(filters);
  const narrowed = !isDefault(filters);

  const statusText = loading
    ? 'Loading campaigns…'
    : results.error
      ? 'Campaigns could not be loaded.'
      : total === null
        ? ''
        : `${total.toLocaleString('en-IN')} ${total === 1 ? 'campaign' : 'campaigns'}${
            items.length < total ? `, showing ${items.length.toLocaleString('en-IN')}` : ''
          }`;

  const panel = (
    <FilterPanel
      filters={filters}
      update={update}
      categories={categories.data}
      allowSaved={allowSaved}
      minBudget={minBudget}
      maxBudget={maxBudget}
      setMinBudget={setMinBudget}
      setMaxBudget={setMaxBudget}
      flushBudgets={flushBudgets}
    />
  );

  const heading =
    variant === 'public' ? (
      <section className="border-b border-line bg-surface">
        <Container className="flex flex-col gap-3 py-10 sm:py-12">
          <h1 className="text-3xl font-bold tracking-tight text-fg sm:text-4xl">
            Discover campaigns
          </h1>
          <p className="max-w-2xl text-fg-secondary">
            Live campaigns from brands in India. Filter by platform, category and how rewards are
            paid, then open a campaign to read its rules before you join.
          </p>
        </Container>
      </section>
    ) : (
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Discover</h1>
        <p className="text-sm text-fg-secondary">
          Find campaigns that fit your content. Save the ones you like to come back later.
        </p>
      </div>
    );

  const body = (
    <div className="flex flex-col gap-5">
      <form
        role="search"
        aria-label="Campaigns"
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          flushSearch();
        }}
      >
        <label htmlFor={searchId} className="sr-only">
          Search campaigns
        </label>
        <Input
          id={searchId}
          type="search"
          value={search}
          maxLength={100}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by campaign title or description"
          className="h-11 min-w-0 flex-1"
        />
        <Button type="submit" className="h-11 shrink-0" aria-label="Search">
          <Search className="size-4" aria-hidden />
          <span className="hidden sm:inline">Search</span>
        </Button>
      </form>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <p
          id={statusId}
          aria-live="polite"
          aria-atomic="true"
          className="text-sm font-medium text-fg"
        >
          {statusText}
        </p>
        <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
          <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-none">
            <Label htmlFor={sortId} className="text-xs font-normal text-fg-secondary">
              Sort by
            </Label>
            <Select
              id={sortId}
              value={filters.sort}
              onChange={(e) => update({ sort: e.target.value as DiscoverFilters['sort'] })}
              className="h-11 sm:w-56"
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value} disabled={o.disabled}>
                  {o.label}
                </option>
              ))}
            </Select>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="h-11 lg:hidden"
            aria-haspopup="dialog"
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen(true)}
          >
            <SlidersHorizontal className="size-4" aria-hidden />
            Filters{filterCount ? ` (${filterCount})` : ''}
          </Button>
          {narrowed && (
            <Button type="button" variant="ghost" className="h-11" onClick={reset}>
              <RotateCcw className="size-4" aria-hidden />
              Reset filters
            </Button>
          )}
        </div>
      </div>

      <div className="flex gap-8">
        <aside aria-label="Filters" className="hidden w-64 shrink-0 lg:block xl:w-72">
          <h2 className="mb-4 text-base font-semibold text-fg">Filters</h2>
          {panel}
        </aside>

        <section aria-labelledby={`${statusId}-h`} className="min-w-0 flex-1">
          <h2 id={`${statusId}-h`} className="sr-only">
            Campaign results
          </h2>
          {loading && (
            <div aria-busy="true" className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <CardSkeleton key={i} />
              ))}
            </div>
          )}
          {results.error && !loading && (
            <Alert tone="danger" className="flex flex-col items-start gap-3">
              <span>{errorText(results.error, 'Campaigns could not be loaded.')}</span>
              <span className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-11"
                  onClick={() => void results.refetch()}
                >
                  Try again
                </Button>
                {narrowed && (
                  <Button size="sm" variant="ghost" className="min-h-11" onClick={reset}>
                    Reset filters
                  </Button>
                )}
              </span>
            </Alert>
          )}
          {!loading && !results.error && items.length === 0 && (
            <EmptyState
              title={narrowed ? 'No campaigns match these filters' : 'No live campaigns yet'}
              description={
                narrowed
                  ? 'Try removing a filter or widening the budget range.'
                  : 'Brands are setting up their first campaigns. Check back soon.'
              }
              action={
                narrowed ? (
                  <Button variant="secondary" className="h-11" onClick={reset}>
                    <RotateCcw className="size-4" aria-hidden /> Reset filters
                  </Button>
                ) : undefined
              }
            />
          )}
          {items.length > 0 && (
            <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
              {items.map((c) => (
                <li key={c.id}>
                  <CampaignCard
                    card={c}
                    href={
                      variant === 'creator' ? `/creator/campaigns/${c.id}` : `/campaigns/${c.slug}`
                    }
                    showSave={viewer.isCreator}
                    onSavedChange={
                      filters.saved
                        ? () => void qc.invalidateQueries({ queryKey: ['discover'] })
                        : undefined
                    }
                  />
                </li>
              ))}
            </ul>
          )}
          {results.hasNextPage && (
            <div className="mt-6 flex flex-col items-center gap-2">
              <Button
                variant="secondary"
                className="h-11"
                loading={results.isFetchingNextPage}
                aria-describedby={statusId}
                onClick={() => void results.fetchNextPage()}
              >
                Load more campaigns
              </Button>
            </div>
          )}
          {results.isFetchNextPageError && (
            <Alert tone="danger" className="mt-4">
              More campaigns could not be loaded. Try again.
            </Alert>
          )}
        </section>
      </div>

      <Dialog
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Filters"
        description="Changes apply straight away."
        footer={
          <>
            <Button
              variant="ghost"
              className="h-11"
              onClick={() => {
                reset();
                setDrawerOpen(false);
              }}
            >
              Reset filters
            </Button>
            <Button className="h-11" onClick={() => setDrawerOpen(false)}>
              {total === null ? 'Show results' : `Show ${total.toLocaleString('en-IN')} results`}
            </Button>
          </>
        }
      >
        <div className="max-h-[60dvh] overflow-y-auto pr-1">{drawerOpen && panel}</div>
      </Dialog>
    </div>
  );

  if (variant === 'public') {
    return (
      <>
        {heading}
        <Container className="py-8 sm:py-10">{body}</Container>
      </>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {heading}
      {body}
    </div>
  );
}
