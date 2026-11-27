import { describe, expect, it } from 'vitest';
import {
  updateOrganizationSchema,
  ERROR_CODES,
  ERROR_STATUS,
  moneyStringSchema,
  ORG_ROLE_PERMISSIONS,
  ORG_ROLES,
  ORG_ROLES_BY_TYPE,
  PLATFORM_ROLE_PERMISSIONS,
  registerRequestSchema,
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
