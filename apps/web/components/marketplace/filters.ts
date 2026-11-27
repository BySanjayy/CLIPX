import {
  CONTENT_TYPES,
  DISCOVERY_SORTS,
  ENABLED_PLATFORMS,
  REWARD_MODELS,
  type ContentType,
  type Platform,
  type RewardModel,
} from '@clipx/contracts';

/**
 * Discover filters <-> URL (MS §10.2 "URL-persistent filters") and <-> the GET /campaigns
 * query (MS §35). The API rejects unknown parameters, so only known keys are ever sent.
 * Budgets are typed in whole rupees and sent as paise strings (D-012).
 */

export type DiscoverySort = (typeof DISCOVERY_SORTS)[number];

export interface DiscoverFilters {
  search: string;
  sort: DiscoverySort;
  category: string;
  platform: Platform | '';
  contentType: ContentType | '';
  rewardModel: RewardModel | '';
  /** Whole rupees as typed (digits only); empty = no bound. */
  minBudget: string;
  maxBudget: string;
  joinable: boolean;
  featured: boolean;
  saved: boolean;
}

export const DEFAULT_SORT: DiscoverySort = 'newest';

export const DEFAULT_FILTERS: DiscoverFilters = {
  search: '',
  sort: DEFAULT_SORT,
  category: '',
  platform: '',
  contentType: '',
  rewardModel: '',
  minBudget: '',
  maxBudget: '',
  joinable: false,
  featured: false,
  saved: false,
};

/** Sort options in display order. "Most rewarded" needs Phase 3 reward data. */
export const SORT_OPTIONS: { value: DiscoverySort; label: string; disabled?: boolean }[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'ending_soon', label: 'Ending soon' },
  { value: 'highest_budget', label: 'Highest budget' },
  { value: 'highest_rate', label: 'Highest reward rate' },
  { value: 'most_creators', label: 'Most creators' },
  { value: 'featured', label: 'Featured first' },
  { value: 'recommended', label: 'Recommended for you' },
  { value: 'most_rewarded', label: 'Most rewarded (available with tracking)', disabled: true },
];

const RUPEES = /^[0-9]{1,13}$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function oneOf<T extends string>(list: readonly T[], v: string | null): T | '' {
  return v && (list as readonly string[]).includes(v) ? (v as T) : '';
}

interface ParamsLike {
  get(name: string): string | null;
}

/** Read filters from the page URL. Invalid values are ignored (never sent to the API). */
export function parseFilters(params: ParamsLike, opts: { allowSaved: boolean }): DiscoverFilters {
  const sort = oneOf(DISCOVERY_SORTS, params.get('sort'));
  const category = (params.get('category') ?? '').trim().toLowerCase();
  const budget = (k: string) => {
    const v = (params.get(k) ?? '').trim();
    return RUPEES.test(v) ? String(BigInt(v)) : '';
  };
  return {
    search: (params.get('search') ?? '').slice(0, 100),
    // "Most rewarded" is not available yet: fall back to the default instead of a 422.
    sort: sort && sort !== 'most_rewarded' ? sort : DEFAULT_SORT,
    category: SLUG.test(category) && category.length <= 60 ? category : '',
    // Only launch platforms are offered (TikTok, Facebook and X are disabled, REQ-18.04).
    platform: oneOf(ENABLED_PLATFORMS, params.get('platform')),
    contentType: oneOf(CONTENT_TYPES, params.get('contentType')),
    rewardModel: oneOf(REWARD_MODELS, params.get('rewardModel')),
    minBudget: budget('minBudget'),
    maxBudget: budget('maxBudget'),
    joinable: params.get('joinable') === 'true',
    featured: params.get('featured') === 'true',
    saved: opts.allowSaved && params.get('saved') === 'true',
  };
}

/** The page URL query for these filters (defaults omitted, stable key order). */
export function filtersToSearch(f: DiscoverFilters): string {
  const p = new URLSearchParams();
  // Kept as typed (not trimmed) so the URL never rewrites a search that is still being typed.
  if (f.search.trim()) p.set('search', f.search.slice(0, 100));
  if (f.sort !== DEFAULT_SORT) p.set('sort', f.sort);
  if (f.category) p.set('category', f.category);
  if (f.platform) p.set('platform', f.platform);
  if (f.contentType) p.set('contentType', f.contentType);
  if (f.rewardModel) p.set('rewardModel', f.rewardModel);
  if (f.minBudget) p.set('minBudget', f.minBudget);
  if (f.maxBudget) p.set('maxBudget', f.maxBudget);
  if (f.joinable) p.set('joinable', 'true');
  if (f.featured) p.set('featured', 'true');
  if (f.saved) p.set('saved', 'true');
  return p.toString();
}

const toPaise = (rupees: string) => (BigInt(rupees) * 100n).toString();

/** Problem with the typed budget range, or null when it is usable. */
export function budgetError(f: Pick<DiscoverFilters, 'minBudget' | 'maxBudget'>): string | null {
  for (const v of [f.minBudget, f.maxBudget]) {
    if (v && !RUPEES.test(v)) return 'Enter whole rupees using digits only.';
  }
  if (f.minBudget && f.maxBudget && BigInt(f.minBudget) > BigInt(f.maxBudget)) {
    return 'The minimum budget must not be more than the maximum.';
  }
  return null;
}

/** GET /campaigns query string for one page. */
export function filtersToApiQuery(
  f: DiscoverFilters,
  page: { limit: number; cursor?: string | null },
): string {
  const p = new URLSearchParams();
  if (f.search.trim()) p.set('search', f.search.trim().slice(0, 100));
  if (f.category) p.set('category', f.category);
  if (f.platform) p.set('platform', f.platform);
  if (f.rewardModel) p.set('rewardModel', f.rewardModel);
  if (f.contentType) p.set('contentType', f.contentType);
  if (!budgetError(f)) {
    if (f.minBudget) p.set('minBudgetMinor', toPaise(f.minBudget));
    if (f.maxBudget) p.set('maxBudgetMinor', toPaise(f.maxBudget));
  }
  if (f.joinable) p.set('joinable', 'true');
  if (f.featured) p.set('featured', 'true');
  if (f.saved) p.set('saved', 'true');
  p.set('sort', f.sort === 'most_rewarded' ? DEFAULT_SORT : f.sort);
  p.set('limit', String(page.limit));
  if (page.cursor) p.set('cursor', page.cursor);
  return p.toString();
}

/** Number of filters that narrow the results (sort and search not counted). */
export function activeFilterCount(f: DiscoverFilters): number {
  return [
    f.category,
    f.platform,
    f.contentType,
    f.rewardModel,
    f.minBudget,
    f.maxBudget,
    f.joinable,
    f.featured,
    f.saved,
  ].filter(Boolean).length;
}

export const isDefault = (f: DiscoverFilters) => filtersToSearch(f) === '';
