import { describe, expect, it } from 'vitest';
import { buildPatch, formFromDetail, keyOfPath, type FormState } from './builder-form';
import {
  isoToIstInput,
  istInputToIso,
  money,
  paiseToRupeesInput,
  rupeesInputToPaise,
} from './format';
import type { CampaignDetail } from './types';

const detail = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Monsoon clips',
  status: 'DRAFT',
  visibility: 'PUBLIC',
  brand: null,
  category: null,
  shortDescription: null,
  description: null,
  objective: null,
  thumbnailFileId: null,
  coverFileId: null,
  contentType: null,
  customFormatNote: null,
  rewardModel: 'CPM',
  rewardRules: { ratePerThousandViewsMinor: '25050', minimumEligibleViews: 1000 },
  platforms: ['YOUTUBE', 'TIKTOK'],
  requirements: null,
  schedule: {
    startsAt: '2026-12-01T04:30:00.000Z',
    endsAt: null,
    submissionDeadlineAt: null,
    reviewDeadlineAt: null,
    trackingPeriodDays: null,
    settlementIntervalDays: null,
    holdDurationDays: null,
  },
  maxCreators: null,
  applicationQuestions: [],
  budget: { requestedRewardBudgetMinor: '5000000' },
} as unknown as CampaignDetail;

describe('money and time inputs', () => {
  it('converts rupees to paise strings without floating point', () => {
    expect(rupeesInputToPaise('50,000')).toEqual({ ok: true, value: '5000000' });
    expect(rupeesInputToPaise('1250.5')).toEqual({ ok: true, value: '125050' });
    expect(rupeesInputToPaise('')).toEqual({ ok: true, value: null });
    expect(rupeesInputToPaise('0').ok).toBe(false);
    expect(rupeesInputToPaise('12.345').ok).toBe(false);
    expect(rupeesInputToPaise('1e5').ok).toBe(false);
    expect(paiseToRupeesInput('125050')).toBe('1250.50');
    expect(paiseToRupeesInput('5000000')).toBe('50000');
    expect(money('5000000')).toBe('₹50,000.00');
    expect(money(null)).toBeNull();
  });

  it('shows IST and sends ISO with the +05:30 offset', () => {
    expect(isoToIstInput('2026-12-01T04:30:00.000Z')).toBe('2026-12-01T10:00');
    expect(istInputToIso('2026-12-01T10:00')).toEqual({
      ok: true,
      value: '2026-12-01T10:00:00+05:30',
    });
    expect(istInputToIso('')).toEqual({ ok: true, value: null });
  });
});

describe('builder patch', () => {
  it('reads a campaign into the form (rupees, IST, enabled platforms only)', () => {
    const f = formFromDetail(detail);
    expect(f.budget).toBe('50000');
    expect(f.rewardRules).toEqual({
      ratePerThousandViewsMinor: '250.50',
      minimumEligibleViews: '1000',
    });
    expect(f.platforms).toEqual(['YOUTUBE']);
    expect(f.startsAt).toBe('2026-12-01T10:00');
  });

  it('sends valid fields and holds back invalid ones with a field error', () => {
    const f: FormState = {
      ...formFromDetail(detail),
      budget: 'abc',
      shortDescription: '  Short  ',
      endsAt: '2026-11-30T10:00',
    };
    const { patch, sent, errors } = buildPatch(f, [
      'requestedRewardBudgetMinor',
      'shortDescription',
      'endsAt',
      'rewardRules',
    ]);
    expect(sent).toEqual(['shortDescription', 'rewardRules']);
    expect(patch).toEqual({
      shortDescription: 'Short',
      rewardRules: { ratePerThousandViewsMinor: '25050', minimumEligibleViews: 1000 },
    });
    expect(Object.keys(errors).sort()).toEqual(['endsAt', 'requestedRewardBudgetMinor']);
  });

  it('only sends the selected model settings and maps API paths to patch keys', () => {
    const f: FormState = {
      ...formFromDetail(detail),
      rewardModel: 'FIXED_PER_POST',
      rewardRules: { amountPerPostMinor: '500', ratePerThousandViewsMinor: '250' },
    };
    const { patch } = buildPatch(f, ['rewardModel', 'rewardRules']);
    expect(patch).toEqual({
      rewardModel: 'FIXED_PER_POST',
      rewardRules: { amountPerPostMinor: '50000' },
    });
    expect(keyOfPath('rewardRules.amountPerPostMinor')).toBe('rewardRules');
    expect(keyOfPath('requirements.maxDurationSeconds')).toBe('requirements');
  });

  it('validates requirement lists and durations before sending', () => {
    const f = formFromDetail(detail);
    f.requirements.geoCountries = 'in, India';
    f.requirements.minDurationSeconds = '60';
    f.requirements.maxDurationSeconds = '15';
    const { sent, errors } = buildPatch(f, ['requirements']);
    expect(sent).toEqual([]);
    expect(errors['requirements.geoCountries']).toMatch(/two-letter/);
    expect(errors['requirements.maxDurationSeconds']).toMatch(/at least the minimum/);
  });
});
