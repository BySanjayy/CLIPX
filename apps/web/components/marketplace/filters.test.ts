import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FILTERS,
  activeFilterCount,
  budgetError,
  filtersToApiQuery,
  filtersToSearch,
  parseFilters,
} from './filters';
import { inr, rewardRateText } from './format';

const params = (q: string) => new URLSearchParams(q);

describe('discover filters', () => {
  it('round-trips known filters through the page URL', () => {
    const f = parseFilters(
      params(
        'search=podcast&sort=ending_soon&category=gaming&platform=YOUTUBE&contentType=CLIPPING' +
          '&rewardModel=CPM&minBudget=5000&maxBudget=100000&joinable=true&featured=true',
      ),
      { allowSaved: false },
    );
    expect(f).toMatchObject({
      search: 'podcast',
      sort: 'ending_soon',
      category: 'gaming',
      platform: 'YOUTUBE',
      contentType: 'CLIPPING',
      rewardModel: 'CPM',
      minBudget: '5000',
      maxBudget: '100000',
      joinable: true,
      featured: true,
      saved: false,
    });
    expect(parseFilters(params(filtersToSearch(f)), { allowSaved: false })).toEqual(f);
  });

  it('ignores unknown or invalid values instead of sending them to the API', () => {
    const f = parseFilters(
      params('sort=most_rewarded&platform=MYSPACE&minBudget=12.5&category=Bad Slug&saved=true'),
      { allowSaved: false },
    );
    expect(f).toEqual(DEFAULT_FILTERS);
    expect(filtersToSearch(f)).toBe('');
  });

  it('only honours the saved filter where it is allowed', () => {
    expect(parseFilters(params('saved=true'), { allowSaved: true }).saved).toBe(true);
  });

  it('maps rupees to paise strings and never sends most_rewarded', () => {
    const q = new URLSearchParams(
      filtersToApiQuery(
        { ...DEFAULT_FILTERS, minBudget: '500', maxBudget: '2000', sort: 'most_rewarded' },
        { limit: 24, cursor: 'abc' },
      ),
    );
    expect(q.get('minBudgetMinor')).toBe('50000');
    expect(q.get('maxBudgetMinor')).toBe('200000');
    expect(q.get('sort')).toBe('newest');
    expect(q.get('limit')).toBe('24');
    expect(q.get('cursor')).toBe('abc');
    expect([...q.keys()].every((k) => !['minBudget', 'maxBudget'].includes(k))).toBe(true);
  });

  it('drops an inverted budget range and explains it', () => {
    const f = { ...DEFAULT_FILTERS, minBudget: '9000', maxBudget: '100' };
    expect(budgetError(f)).toMatch(/minimum/);
    const q = new URLSearchParams(filtersToApiQuery(f, { limit: 24 }));
    expect(q.has('minBudgetMinor')).toBe(false);
    expect(q.has('maxBudgetMinor')).toBe(false);
  });

  it('counts narrowing filters only', () => {
    expect(activeFilterCount({ ...DEFAULT_FILTERS, search: 'x', sort: 'featured' })).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, platform: 'INSTAGRAM', joinable: true })).toBe(
      2,
    );
  });
});

describe('format helpers', () => {
  it('formats paise strings as INR without floating point', () => {
    expect(inr('5000000')).toBe('₹50,000');
    expect(inr('12345678901')).toBe('₹12,34,56,789.01');
    expect(inr(null)).toBeNull();
    expect(inr('12.5')).toBeNull();
  });

  it('describes the reward rate for each model from API fields only', () => {
    const rate = {
      ratePerThousandViewsMinor: '10000',
      amountPerPostMinor: null,
      cycleAmountMinor: null,
    };
    expect(rewardRateText('CPM', rate)).toBe('₹100 per 1,000 eligible views');
    expect(rewardRateText('FIXED_PER_POST', rate)).toBeNull();
    expect(rewardRateText(null, rate)).toBeNull();
  });
});
