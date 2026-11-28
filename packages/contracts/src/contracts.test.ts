import { describe, expect, it } from 'vitest';
import {
  updateOrganizationSchema,
  CAMPAIGN_STATUSES,
  CAMPAIGN_TRANSITIONS,
  campaignDraftPatchSchema,
  cpmRulesSchema,
  ERROR_CODES,
  ERROR_STATUS,
  fixedPerPostRulesSchema,
  moneyStringSchema,
  ORG_ROLE_PERMISSIONS,
  ORG_ROLES,
  ORG_ROLES_BY_TYPE,
  PLATFORM_PERMISSIONS,
  PLATFORM_ROLE_PERMISSIONS,
  PLATFORM_ROLES,
  registerRequestSchema,
  retainerRulesSchema,
  type CampaignStatus,
  type PlatformPermission,
} from './index';

describe('error catalog', () => {
  it('has a status for every code', () => {
    for (const code of ERROR_CODES) expect(ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
  });
});

describe('money string', () => {
  it('accepts integer paise strings only', () => {
    expect(moneyStringSchema.safeParse('5000000').success).toBe(true);
    expect(moneyStringSchema.safeParse('50.00').success).toBe(false);
    expect(moneyStringSchema.safeParse('007').success).toBe(false);
    expect(moneyStringSchema.safeParse('99999999999999999999').success).toBe(false);
    expect(moneyStringSchema.safeParse('9223372036854775807').success).toBe(true);
    expect(moneyStringSchema.safeParse('abc').success).toBe(false);
  });
});

describe('register schema', () => {
  const valid = {
    email: '  Asha@Example.COM ',
    password: 'correct horse battery',
    displayName: 'Asha',
    acceptTerms: true,
  };
  it('normalizes email and defaults intent', () => {
    const r = registerRequestSchema.parse(valid);
    expect(r.email).toBe('asha@example.com');
    expect(r.intent).toBe('creator');
  });
  it('rejects weak passwords and missing consent', () => {
    expect(registerRequestSchema.safeParse({ ...valid, password: 'short' }).success).toBe(false);
    expect(registerRequestSchema.safeParse({ ...valid, password: 'aaaaaaaaaaaa' }).success).toBe(
      false,
    );
    expect(registerRequestSchema.safeParse({ ...valid, acceptTerms: false }).success).toBe(false);
  });
});

describe('RBAC catalog (MS §11 examples)', () => {
  it('analyst cannot modify campaign budgets', () => {
    expect(ORG_ROLE_PERMISSIONS.brand_analyst).not.toContain('campaign:budget:update');
  });
  it('moderator cannot move money or change budgets', () => {
    expect(ORG_ROLE_PERMISSIONS.brand_moderator).not.toContain('billing:fund');
    expect(ORG_ROLE_PERMISSIONS.brand_moderator).not.toContain('campaign:budget:update');
    expect(ORG_ROLE_PERMISSIONS.brand_moderator).toContain('submission:review');
  });
  it('support agent cannot reveal identity documents', () => {
    expect(PLATFORM_ROLE_PERMISSIONS.support_agent).not.toContain('kyc:documents:reveal');
  });
  it('creators have no admin or finance permissions', () => {
    expect(PLATFORM_ROLE_PERMISSIONS.creator).toEqual(['creator:self']);
  });
  it('every org-type role list uses known roles', () => {
    for (const roles of Object.values(ORG_ROLES_BY_TYPE))
      for (const r of roles) expect(ORG_ROLES).toContain(r);
  });
});

describe('organization website URL', () => {
  it('accepts http(s) and rejects script/data URLs', () => {
    expect(
      updateOrganizationSchema.safeParse({ websiteUrl: 'https://masala.example' }).success,
    ).toBe(true);
    expect(updateOrganizationSchema.safeParse({ websiteUrl: 'javascript:alert(1)' }).success).toBe(
      false,
    );
    expect(updateOrganizationSchema.safeParse({ websiteUrl: 'data:text/html,x' }).success).toBe(
      false,
    );
  });
});

describe('positive money (R-9, D-032 F7): never throws, only fails validation', () => {
  const cases: [string, boolean][] = [
    ['abc', false],
    ['1.5', false],
    ['-1', false],
    ['0', false],
    ['', false],
    [' 1', false],
    ['0x10', false],
    ['1e3', false],
    ['9223372036854775807', true],
    ['9223372036854775808', false],
    ['99999999999999999999', false],
    ['10000', true],
  ];
  it.each(cases)('reward rule money %j -> valid %s', (value, ok) => {
    for (const parse of [
      () => cpmRulesSchema.safeParse({ ratePerThousandViewsMinor: value }),
      () => fixedPerPostRulesSchema.safeParse({ amountPerPostMinor: value }),
      () =>
        retainerRulesSchema.safeParse({
          cycleAmountMinor: value,
          deliverablesPerCycle: 1,
          cycleLengthDays: 30,
        }),
      () => campaignDraftPatchSchema.safeParse({ requestedRewardBudgetMinor: value }),
      () => cpmRulesSchema.partial().safeParse({ perCreatorCapMinor: value }),
    ]) {
      let r: ReturnType<typeof parse> | undefined;
      expect(() => {
        r = parse();
      }).not.toThrow();
      expect(r!.success).toBe(ok);
    }
  });
  it('reports a zero or negative amount with the "greater than 0" message', () => {
    const r = cpmRulesSchema.safeParse({ ratePerThousandViewsMinor: '0' });
    expect(r.success).toBe(false);
    expect(r.error!.issues.map((i) => i.message)).toContain('Must be greater than 0');
  });
});

describe('submission:read (P-5, PERMISSIONS_MATRIX §4.1)', () => {
  it('owner, admin, moderator and analyst hold it; member does not', () => {
    for (const role of ['brand_owner', 'brand_admin', 'brand_moderator', 'brand_analyst'] as const)
      expect(ORG_ROLE_PERMISSIONS[role], role).toContain('submission:read');
    expect(ORG_ROLE_PERMISSIONS.brand_member).not.toContain('submission:read');
  });
  it('changes nothing else for the roles that shared ORG_READ', () => {
    const sorted = (l: readonly string[]) => [...l].sort();
    expect(sorted(ORG_ROLE_PERMISSIONS.brand_member)).toEqual(['campaign:read', 'org:read']);
    expect(sorted(ORG_ROLE_PERMISSIONS.brand_moderator)).toEqual(
      sorted([
        'org:read',
        'campaign:read',
        'submission:read',
        'submission:review',
        'org:members:read',
        'campaign:applications:review',
      ]),
    );
    expect(sorted(ORG_ROLE_PERMISSIONS.brand_analyst)).toEqual(
      sorted(['org:read', 'campaign:read', 'submission:read', 'analytics:read', 'billing:read']),
    );
    expect(ORG_ROLE_PERMISSIONS.agency_manager).toContain('submission:read');
    expect(ORG_ROLE_PERMISSIONS.agency_owner).toContain('submission:read');
  });
});

describe('support permissions (P-1, PERMISSIONS_MATRIX §4.2 "support tickets / appeals read")', () => {
  const holders = (p: PlatformPermission) =>
    PLATFORM_ROLES.filter((r) => PLATFORM_ROLE_PERMISSIONS[r].includes(p)).sort();
  it('reading the support queue: support agent, risk reviewer, super admin', () => {
    expect(PLATFORM_PERMISSIONS).toContain('admin:support:read');
    expect(holders('admin:support:read')).toEqual([
      'risk_reviewer',
      'super_admin',
      'support_agent',
    ]);
  });
  it('working tickets (replies, notes, status, assignment): support agent and super admin', () => {
    expect(holders('admin:support:tickets')).toEqual(['super_admin', 'support_agent']);
  });
  it('platform admin holds neither', () => {
    expect(PLATFORM_ROLE_PERMISSIONS.platform_admin).not.toContain('admin:support:read');
    expect(PLATFORM_ROLE_PERMISSIONS.platform_admin).not.toContain('admin:support:tickets');
  });
});

describe('campaign transition table equals STATE_MACHINES §1 (P-7)', () => {
  // C1..C22 except C18 (reinstate to the previous state is its own action, not in the table).
  const EXPECTED: Record<CampaignStatus, CampaignStatus[]> = {
    DRAFT: ['PENDING_REVIEW', 'CANCELLED'],
    PENDING_REVIEW: ['APPROVED', 'REJECTED', 'CANCELLED', 'SUSPENDED'],
    APPROVED: ['FUNDING_REQUIRED', 'SCHEDULED', 'CANCELLED', 'SUSPENDED', 'PENDING_REVIEW'],
    FUNDING_REQUIRED: ['SCHEDULED', 'CANCELLED', 'SUSPENDED', 'PENDING_REVIEW'],
    SCHEDULED: ['ACTIVE', 'CANCELLED', 'SUSPENDED', 'PENDING_REVIEW'],
    ACTIVE: ['PAUSED', 'SUBMISSIONS_CLOSED', 'CANCELLED', 'SUSPENDED'],
    PAUSED: ['ACTIVE', 'SUBMISSIONS_CLOSED', 'CANCELLED', 'SUSPENDED'],
    SUBMISSIONS_CLOSED: ['SETTLING', 'CANCELLED', 'SUSPENDED'],
    SETTLING: ['COMPLETED', 'SUSPENDED'],
    COMPLETED: ['ARCHIVED'],
    ARCHIVED: [],
    REJECTED: ['DRAFT', 'ARCHIVED'],
    CANCELLED: ['ARCHIVED'],
    SUSPENDED: ['CANCELLED'],
  };
  it('has exactly the documented edges', () => {
    for (const s of CAMPAIGN_STATUSES) {
      expect([...CAMPAIGN_TRANSITIONS[s]].sort(), s).toEqual([...EXPECTED[s]].sort());
    }
  });
  it('reaches FUNDING_REQUIRED only from APPROVED (C4)', () => {
    const into = CAMPAIGN_STATUSES.filter((s) =>
      CAMPAIGN_TRANSITIONS[s].includes('FUNDING_REQUIRED'),
    );
    expect(into).toEqual(['APPROVED']);
  });
});
