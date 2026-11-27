import { z } from 'zod';
import { ORG_ROLES, ORG_TYPES } from './rbac';
import { emailSchema } from './auth';

export const createOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    type: z.enum(ORG_TYPES),
  })
  .strict();

export const updateOrganizationSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    // http(s) only: a javascript: or data: URL rendered as a link would be stored XSS.
    websiteUrl: z
      .url({ protocol: /^https?$/ })
      .max(300)
      .nullable(),
  })
  .partial()
  .strict();

export const organizationSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  type: z.enum(ORG_TYPES),
  status: z.enum(['active', 'suspended']),
  websiteUrl: z.string().nullable(),
  myRole: z.enum(ORG_ROLES),
  createdAt: z.string(),
  version: z.number().int(),
});
export type OrganizationDto = z.infer<typeof organizationSchema>;

export const memberSchema = z.object({
  id: z.uuid(),
  userId: z.uuid(),
  displayName: z.string(),
  email: z.string(),
  role: z.enum(ORG_ROLES),
  joinedAt: z.string(),
});
export type MemberDto = z.infer<typeof memberSchema>;

export const inviteMemberSchema = z
  .object({ email: emailSchema, role: z.enum(ORG_ROLES) })
  .strict();
export const updateMemberSchema = z.object({ role: z.enum(ORG_ROLES) }).strict();
