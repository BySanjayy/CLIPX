/**
 * Role and permission catalog (MS §11). Pure data, shared by API (enforcement)
 * and web (display only; frontend hiding is never the control).
 *
 * Platform roles are global. Organization roles apply only inside one
 * organization (tenant). "Guest" is the unauthenticated state, not a stored role.
 */
export const PLATFORM_ROLES = [
  'creator',
  'support_agent',
  'finance_admin',
  'risk_reviewer',
  'platform_admin',
  'super_admin',
] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const ORG_ROLES = [
  'brand_owner',
  'brand_admin',
  'brand_moderator',
  'brand_analyst',
  'brand_member',
  'agency_owner',
  'agency_manager',
] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const ORG_TYPES = ['brand', 'agency'] as const;
export type OrgType = (typeof ORG_TYPES)[number];

/** Which org roles are valid for each organization type. */
export const ORG_ROLES_BY_TYPE: Record<OrgType, readonly OrgRole[]> = {
  brand: ['brand_owner', 'brand_admin', 'brand_moderator', 'brand_analyst', 'brand_member'],
  agency: ['agency_owner', 'agency_manager', 'brand_moderator', 'brand_analyst', 'brand_member'],
};

export const ORG_PERMISSIONS = [
  'org:read',
  'org:update',
  'org:delete',
  'org:members:read',
  'org:members:invite',
  'org:members:manage',
  'org:brands:manage',
  'campaign:read',
  'campaign:create',
  'campaign:update',
  'campaign:budget:update',
  'campaign:publish',
  'submission:read',
  'submission:review',
  'analytics:read',
  'billing:read',
  'billing:fund',
  'agency:clients:manage',
  'campaign:applications:review',
  'campaign:invitations:manage',
  'creators:lists:manage',
] as const;
export type OrgPermission = (typeof ORG_PERMISSIONS)[number];

export const PLATFORM_PERMISSIONS = [
  'creator:self',
  'admin:access',
  'admin:users:read',
  'admin:users:suspend',
  'admin:orgs:read',
  /** Read the staff support queue, tickets and attachments (PERMISSIONS_MATRIX §4.2). */
  'admin:support:read',
  /** Work tickets: replies, internal notes, status changes, assignment. */
  'admin:support:tickets',
  'admin:audit:read',
  'admin:flags:manage',
  'admin:settings:manage',
  'admin:roles:manage',
  'risk:review',
  'kyc:documents:reveal',
  'finance:ledger:read',
  'finance:adjustment:propose',
  'finance:adjustment:approve',
  'finance:payout:approve',
  'admin:campaigns:review',
  'admin:campaigns:suspend',
  'admin:featured:manage',
  'admin:categories:manage',
] as const;
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export type Permission = OrgPermission | PlatformPermission;

/** Read access every organization role has (PERMISSIONS_MATRIX §4.1 organization:read, campaign:read_private). */
const ORG_READ: OrgPermission[] = ['org:read', 'campaign:read'];
/** §4.1 submission:read: owner, admin, moderator, analyst (and agency roles); not member. */
const SUBMISSION_READ: OrgPermission[] = ['submission:read'];

export const ORG_ROLE_PERMISSIONS: Record<OrgRole, readonly OrgPermission[]> = {
  brand_owner: [...ORG_PERMISSIONS],
  brand_admin: ORG_PERMISSIONS.filter((p) => p !== 'org:delete'),
  // A moderator reviews content but cannot move money or change budgets.
  brand_moderator: [
    ...ORG_READ,
    ...SUBMISSION_READ,
    'submission:review',
    'org:members:read',
    'campaign:applications:review',
  ],
  // An analyst reads data but cannot modify campaign budgets.
  brand_analyst: [...ORG_READ, ...SUBMISSION_READ, 'analytics:read', 'billing:read'],
  // PERMISSIONS_MATRIX §4.1 (P-5): a member reads the organization and its campaigns only.
  brand_member: [...ORG_READ],
  agency_owner: [...ORG_PERMISSIONS],
  agency_manager: [
    ...ORG_READ,
    ...SUBMISSION_READ,
    'org:members:read',
    'campaign:create',
    'campaign:update',
    'campaign:publish',
    'submission:review',
    'analytics:read',
    'agency:clients:manage',
    'campaign:applications:review',
    'campaign:invitations:manage',
    'creators:lists:manage',
  ],
};

export const PLATFORM_ROLE_PERMISSIONS: Record<PlatformRole, readonly PlatformPermission[]> = {
  creator: ['creator:self'],
  // Support cannot reveal encrypted identity documents; staff ticket views mask PII (§4.2).
  support_agent: [
    'admin:access',
    'admin:users:read',
    'admin:orgs:read',
    'admin:support:read',
    'admin:support:tickets',
  ],
  // Finance can propose adjustments; approval requires a different approver (maker-checker).
  finance_admin: [
    'admin:access',
    'finance:ledger:read',
    'finance:adjustment:propose',
    'finance:adjustment:approve',
    'finance:payout:approve',
  ],
  // PERMISSIONS_MATRIX §4.2 (D-035): a risk reviewer may suspend campaigns, but not approve,
  // reject or reinstate them (admin:campaigns:review). It reads support tickets and appeals
  // (§4.2, P-1) but does not work them.
  risk_reviewer: [
    'admin:access',
    'admin:users:read',
    'risk:review',
    'kyc:documents:reveal',
    'admin:campaigns:suspend',
    'admin:support:read',
  ],
  // §4.2 "support tickets / appeals read": platform admin ✗ (P-1), so no admin:support:*.
  platform_admin: [
    'admin:access',
    'admin:users:read',
    'admin:users:suspend',
    'admin:orgs:read',
    'admin:audit:read',
    'admin:flags:manage',
    'admin:settings:manage',
    'admin:campaigns:review',
    'admin:campaigns:suspend',
    'admin:featured:manage',
    'admin:categories:manage',
  ],
  super_admin: [...PLATFORM_PERMISSIONS],
};

/** Platform roles that must use stronger authentication (MS §11). Enforced from Phase 4 hardening; flagged now. */
export const PRIVILEGED_PLATFORM_ROLES: readonly PlatformRole[] = [
  'support_agent',
  'finance_admin',
  'risk_reviewer',
  'platform_admin',
  'super_admin',
];

/** Actions that require maker-checker (two distinct people). MS §11, §43. */
export const MAKER_CHECKER_PERMISSIONS: readonly PlatformPermission[] = [
  'finance:adjustment:approve',
  'finance:payout:approve',
];
