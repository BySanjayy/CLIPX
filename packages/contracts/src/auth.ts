import { z } from 'zod';
import { ORG_ROLES, ORG_TYPES, PLATFORM_ROLES } from './rbac';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address').max(254));

/** Length-based policy (NIST 800-63B style): 10–128 chars, not all one character. */
export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters')
  .refine((p) => new Set(p).size > 2, 'Choose a less predictable password');

export const ACCOUNT_INTENTS = ['creator', 'brand', 'agency'] as const;

export const registerRequestSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(80),
  intent: z.enum(ACCOUNT_INTENTS).default('creator'),
  /** Required when intent is brand/agency: the first organization is created with the user as owner. */
  organizationName: z.string().trim().min(2).max(120).optional(),
  acceptTerms: z.literal(true, { error: 'You must accept the terms to continue' }),
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const tokenRequestSchema = z.object({ token: z.string().min(20).max(200) });
export const emailRequestSchema = z.object({ email: emailSchema });
export const passwordResetSchema = z.object({
  token: z.string().min(20).max(200),
  password: passwordSchema,
});
export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const userStatusSchema = z.enum(['active', 'suspended', 'deleted']);

export const meResponseSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  emailVerified: z.boolean(),
  displayName: z.string(),
  status: userStatusSchema,
  platformRoles: z.array(z.enum(PLATFORM_ROLES)),
  themePreference: z.enum(['system', 'light', 'dark']),
  activeOrganizationId: z.uuid().nullable(),
  createdAt: z.string(),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const updateMeSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80),
    themePreference: z.enum(['system', 'light', 'dark']),
  })
  .partial()
  .strict();

export const workspaceSchema = z.object({
  kind: z.enum(['creator', 'organization']),
  organizationId: z.uuid().nullable(),
  name: z.string(),
  organizationType: z.enum(ORG_TYPES).nullable(),
  role: z.union([z.enum(ORG_ROLES), z.literal('creator')]),
});
export type Workspace = z.infer<typeof workspaceSchema>;

export const switchWorkspaceSchema = z.object({ organizationId: z.uuid().nullable() });

export const sessionSchema = z.object({
  id: z.uuid(),
  userAgent: z.string().nullable(),
  ipAddress: z.string().nullable(),
  createdAt: z.string(),
  lastUsedAt: z.string(),
  current: z.boolean(),
});
export type SessionInfo = z.infer<typeof sessionSchema>;
