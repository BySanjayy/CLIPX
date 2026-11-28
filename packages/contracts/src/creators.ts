import { z } from 'zod';
import { CONTENT_TYPES, ENABLED_PLATFORMS } from './campaigns';
import { pageQuerySchema } from './envelope';

// ───────────── Availability of Phase-3/4-dependent values (never invented, EP §4) ─────────────

/**
 * A dashboard/analytics value that needs data which does not exist yet is returned as `null`
 * together with one of these statuses, and the UI renders an explicit "not available yet" state.
 */
export const AVAILABILITY_STATUSES = [
  'available_with_tracking_phase_3',
  'available_with_payments_phase_4',
] as const;
export type AvailabilityStatus = (typeof AVAILABILITY_STATUSES)[number];

// ───────────── Creator profile (MS §12 step 2, §32) ─────────────

/** Stored lowercase; same rule as the creator_profiles_handle_chk CHECK constraint. */
export const HANDLE_PATTERN = /^[a-z0-9_]{3,40}$/;
/** Usernames that would let a creator impersonate the platform or its staff. */
export const RESERVED_HANDLES: readonly string[] = [
  'admin',
  'administrator',
  'clipx',
  'clipx_official',
  'help',
  'moderator',
  'official',
  'root',
  'staff',
  'support',
  'system',
];
export const EXPERIENCE_LEVELS = ['new', 'intermediate', 'experienced', 'professional'] as const;
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];

export const handleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(HANDLE_PATTERN, 'Use 3-40 letters, digits or underscores')
  .refine((h) => !RESERVED_HANDLES.includes(h), 'This username is reserved');

const tagList = (max: number) =>
  z
    .array(z.string().trim().min(2).max(40))
    .max(max)
    .transform((list) => [...new Set(list)]);

/** Every editable creator profile field. Unknown keys are rejected (mass assignment, MS §45). */
export const creatorProfileFieldsSchema = z.strictObject({
  handle: handleSchema,
  displayName: z.string().trim().min(1).max(80),
  bio: z.string().trim().max(500).nullable(),
  avatarFileId: z.uuid().nullable(),
  niches: tagList(10),
  languages: tagList(10),
  experienceLevel: z.enum(EXPERIENCE_LEVELS).nullable(),
  profilePublic: z.boolean(),
  leaderboardOptIn: z.boolean(),
});

const atLeastOne = (o: object) => Object.keys(o).length > 0;

export const updateCreatorProfileSchema = creatorProfileFieldsSchema
  .partial()
  .refine(atLeastOne, 'Provide at least one field to change');
export type UpdateCreatorProfile = z.infer<typeof updateCreatorProfileSchema>;

export interface CreatorProfileDto {
  userId: string;
  handle: string | null;
  displayName: string | null;
  bio: string | null;
  avatarFileId: string | null;
  niches: string[];
  languages: string[];
  experienceLevel: ExperienceLevel | null;
  profilePublic: boolean;
  leaderboardOptIn: boolean;
  onboardingStep: number;
  onboardingCompletedAt: string | null;
  /** Account data from user_profiles (MS §12 step 1). Only ever returned to the creator. */
  account: { email: string; name: string; countryCode: string; phoneE164: string | null };
  createdAt: string;
  updatedAt: string;
}

/** Public profile (MS §44 "public creator profiles with privacy controls"): no email or private data. */
export interface PublicCreatorProfileDto {
  id: string;
  handle: string | null;
  displayName: string | null;
  bio: string | null;
  avatarFileId: string | null;
  niches: string[];
  languages: string[];
  experienceLevel: ExperienceLevel | null;
  memberSince: string;
}

// ───────────── Preferences (MS §12 step 4) ─────────────

export const creatorPreferenceFieldsSchema = z.strictObject({
  contentTypes: z
    .array(z.enum(CONTENT_TYPES))
    .max(CONTENT_TYPES.length)
    .transform((l) => [...new Set(l)]),
  /** Only platforms enabled for the India launch (REQ-18.04). */
  platforms: z
    .array(z.enum(ENABLED_PLATFORMS))
    .max(ENABLED_PLATFORMS.length)
    .transform((l) => [...new Set(l)]),
  /** Campaign category slugs: new ones must exist and be active; already stored ones stay valid if a category is later deactivated (R-5). */
  categories: z
    .array(z.string().trim().min(1).max(60))
    .max(20)
    .transform((l) => [...new Set(l)]),
  languages: tagList(10),
});
export const updateCreatorPreferencesSchema = creatorPreferenceFieldsSchema
  .partial()
  .refine(atLeastOne, 'Provide at least one field to change');

export interface CreatorPreferencesDto {
  contentTypes: string[];
  platforms: string[];
  categories: string[];
  languages: string[];
  updatedAt: string | null;
}

// ───────────── Onboarding (MS §12; BR-113: no KYC or bank details to browse) ─────────────

export const ONBOARDING_STEPS = [
  { step: 1, key: 'account', required: true, skippable: false },
  { step: 2, key: 'profile', required: true, skippable: false },
  // Social integrations arrive in Phase 3: skippable, "available later" (REQ-12.03).
  { step: 3, key: 'social_accounts', required: false, skippable: true },
  { step: 4, key: 'preferences', required: true, skippable: false },
  { step: 5, key: 'recommendations', required: false, skippable: true },
] as const;
export type OnboardingStepKey = (typeof ONBOARDING_STEPS)[number]['key'];

export const onboardingAccountStepSchema = z.strictObject({
  name: z.string().trim().min(1).max(80).optional(),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/, 'Use a two-letter country code'),
  /** Optional, stored unverified (OTP verification is FEATURE_GATED). */
  phoneE164: z
    .string()
    .trim()
    .regex(/^\+[1-9][0-9]{6,14}$/, 'Use international format, e.g. +919812345678')
    .nullable()
    .optional(),
  /** Needed only when no terms acceptance is on record yet. */
  acceptTerms: z.literal(true).optional(),
});
export const onboardingProfileStepSchema = creatorProfileFieldsSchema.partial();
export const onboardingSocialStepSchema = z.strictObject({ skip: z.literal(true).optional() });
export const onboardingPreferencesStepSchema = creatorPreferenceFieldsSchema.partial();
export const onboardingRecommendationsStepSchema = z.strictObject({});

export const completeOnboardingStepSchema = z.strictObject({
  step: z.number().int().min(1).max(5),
  data: z.record(z.string(), z.unknown()).default({}),
});

export type OnboardingStepStatus = 'completed' | 'incomplete' | 'available_later' | 'simulated';

export interface OnboardingStepDto {
  step: number;
  key: OnboardingStepKey;
  required: boolean;
  skippable: boolean;
  completed: boolean;
  status: OnboardingStepStatus;
}

export interface OnboardingDto {
  completed: boolean;
  completedAt: string | null;
  currentStep: number;
  canFinish: boolean;
  steps: OnboardingStepDto[];
}

// ───────────── Organization brands (MS §34, REQ-34.03) ─────────────

const httpUrl = z
  .url({ protocol: /^https?$/ })
  .max(300)
  .nullable();
const brandSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, digits and single hyphens')
  .max(80);

export const createBrandSchema = z.strictObject({
  name: z.string().trim().min(2).max(120),
  slug: brandSlug.optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  // http(s) only: a javascript: or data: URL rendered as a link would be stored XSS.
  websiteUrl: httpUrl.optional(),
  logoFileId: z.uuid().nullable().optional(),
});
export const updateBrandSchema = z
  .strictObject({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000).nullable(),
    websiteUrl: httpUrl,
    logoFileId: z.uuid().nullable(),
    archived: z.boolean(),
  })
  .partial()
  .refine(atLeastOne, 'Provide at least one field to change');

export interface BrandDto {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string | null;
  websiteUrl: string | null;
  logoFileId: string | null;
  verified: boolean;
  archived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export const brandListQuerySchema = z.strictObject({
  includeArchived: z.enum(['true', 'false']).default('false'),
});

// ───────────── Dashboards, analytics, activity ─────────────

export const orgDashboardQuerySchema = z.strictObject({ brandId: z.uuid().optional() });
export const activityQuerySchema = pageQuerySchema.extend({ cursor: z.uuid().optional() }).strict();

// ───────────── Saved creator lists (MS §44 brand growth) ─────────────

export const createCreatorListSchema = z.strictObject({ name: z.string().trim().min(1).max(80) });
export const addCreatorListItemSchema = z.strictObject({ creatorId: z.uuid() });

// ───────────── Agencies (MS §34, §44; agency delegation D-031) ─────────────

export const AGENCY_CLIENT_STATUSES = ['invited', 'active', 'declined', 'ended'] as const;
export type AgencyClientStatus = (typeof AGENCY_CLIENT_STATUSES)[number];

export const clientInvitationSchema = z.strictObject({
  clientOrganizationSlug: z.string().trim().toLowerCase().min(1).max(80),
});
export const agencyClientsQuerySchema = pageQuerySchema
  .extend({ cursor: z.uuid().optional(), status: z.enum(AGENCY_CLIENT_STATUSES).optional() })
  .strict();
export const agencyCampaignsQuerySchema = pageQuerySchema
  .extend({ cursor: z.uuid().optional(), clientOrganizationId: z.uuid().optional() })
  .strict();

export interface AgencyRelationshipDto {
  id: string;
  status: AgencyClientStatus;
  agency: { id: string; name: string; slug: string };
  client: { id: string; name: string; slug: string };
  createdAt: string;
  acceptedAt: string | null;
  endedAt: string | null;
}
