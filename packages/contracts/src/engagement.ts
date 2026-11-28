import { z } from 'zod';
import { adminReasonSchema } from './envelope';

/**
 * Phase 2 engagement contracts (workstreams f + g): notifications (MS §41),
 * support tickets (MS §44 Support, MS §10.4 "report campaign"), referral attribution
 * and the leaderboard placeholder (MS §44 Creator growth).
 */

// ───────────── Notifications (MS §41) ─────────────

/** Delivery channels. SMS is FEATURE_GATED (MS §41 "optional SMS"; no approved provider). */
export const NOTIFICATION_CHANNELS = ['inApp', 'email', 'sms'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

const boolQuery = z
  .enum(['true', 'false'])
  .optional()
  .transform((v) => v === 'true');

export const notificationListQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  unreadOnly: boolQuery,
});

export const notificationSchema = z.object({
  id: z.uuid(),
  type: z.string(),
  title: z.string(),
  body: z.string(),
  /** UI routing data only (ids, paths); never financial detail (BR-1405). */
  data: z.record(z.string(), z.unknown()),
  readAt: z.string().nullable(),
  createdAt: z.string(),
});
export type NotificationDto = z.infer<typeof notificationSchema>;

export const notificationPreferenceItemSchema = z
  .strictObject({
    /** Must be one of the server's notification types (GET lists them). */
    type: z.string().min(1).max(60),
    inApp: z.boolean().optional(),
    email: z.boolean().optional(),
  })
  .refine((p) => p.inApp !== undefined || p.email !== undefined, {
    message: 'Set inApp and/or email.',
  });

export const updateNotificationPreferencesSchema = z.strictObject({
  preferences: z.array(notificationPreferenceItemSchema).min(1).max(50),
});
export type UpdateNotificationPreferencesRequest = z.infer<
  typeof updateNotificationPreferencesSchema
>;

export const notificationPreferencesSchema = z.object({
  preferences: z.array(
    z.object({
      type: z.string(),
      inApp: z.boolean(),
      email: z.boolean(),
      /** False for GATED_NOTIFICATION_TYPES: nothing is ever sent and PATCH is refused. */
      available: z.boolean(),
    }),
  ),
  channels: z.object({
    inApp: z.literal('available'),
    email: z.literal('available'),
    sms: z.literal('feature_gated'),
  }),
});
export type NotificationPreferencesDto = z.infer<typeof notificationPreferencesSchema>;

// ───────────── Support (MS §44) ─────────────

export const TICKET_STATUSES = ['OPEN', 'PENDING_USER', 'ESCALATED', 'RESOLVED', 'CLOSED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_CATEGORIES = [
  'ACCOUNT',
  'CAMPAIGN',
  'PAYMENTS',
  'TECHNICAL',
  'COPYRIGHT',
  'REPORT_CAMPAIGN',
  'OTHER',
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

/** Statuses support staff may set. OPEN is entered by creation or a requester reply. */
export const STAFF_TICKET_STATUSES = ['PENDING_USER', 'ESCALATED', 'RESOLVED', 'CLOSED'] as const;
export type StaffTicketStatus = (typeof STAFF_TICKET_STATUSES)[number];

/**
 * Ticket transitions (chosen, Phase 2). CLOSED is terminal: a closed ticket is never
 * reopened; the requester opens a new one. Same-status "changes" are rejected.
 */
export const TICKET_TRANSITIONS: Record<TicketStatus, readonly TicketStatus[]> = {
  OPEN: ['PENDING_USER', 'ESCALATED', 'RESOLVED', 'CLOSED'],
  PENDING_USER: ['OPEN', 'ESCALATED', 'RESOLVED', 'CLOSED'],
  ESCALATED: ['PENDING_USER', 'RESOLVED', 'CLOSED'],
  RESOLVED: ['OPEN', 'PENDING_USER', 'ESCALATED', 'CLOSED'],
  CLOSED: [],
};

export function canTransitionTicket(from: TicketStatus, to: TicketStatus): boolean {
  return TICKET_TRANSITIONS[from].includes(to);
}

const ticketBody = z.string().trim().min(1).max(5000);

export const createTicketSchema = z
  .strictObject({
    category: z.enum(TICKET_CATEGORIES),
    subject: z.string().trim().min(3).max(160),
    body: ticketBody,
    campaignId: z.uuid().optional(),
    attachmentFileId: z.uuid().optional(),
  })
  .refine((t) => t.category !== 'REPORT_CAMPAIGN' || !!t.campaignId, {
    path: ['campaignId'],
    message: 'Choose the campaign you are reporting.',
  });
export type CreateTicketRequest = z.infer<typeof createTicketSchema>;

export const ticketReplySchema = z.strictObject({
  body: ticketBody,
  attachmentFileId: z.uuid().optional(),
});

export const staffTicketMessageSchema = z.strictObject({
  body: ticketBody,
  /** Internal notes are visible to support staff only, never to the requester. */
  isInternal: z.boolean().default(false),
  attachmentFileId: z.uuid().optional(),
});

export const staffTicketStatusSchema = z.strictObject({
  status: z.enum(STAFF_TICKET_STATUSES),
  expectedVersion: z.number().int().min(1).max(2_147_483_647),
  /** MS §38: recorded in the audit log (staff only; the requester sees the new status). */
  reason: adminReasonSchema,
});

export const assignTicketSchema = z.strictObject({
  /** null unassigns. */
  assigneeUserId: z.uuid().nullable(),
  /** MS §38: recorded in the audit log. */
  reason: adminReasonSchema,
});

export const ticketListQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(TICKET_STATUSES).optional(),
  category: z.enum(TICKET_CATEGORIES).optional(),
});

export const adminTicketQueueQuerySchema = ticketListQuerySchema.extend({
  /** 'me', 'unassigned', or a staff user id. */
  assignee: z.union([z.literal('me'), z.literal('unassigned'), z.uuid()]).optional(),
});

export const ticketAttachmentSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  contentType: z.string(),
  sizeBytes: z.number().int(),
  scanStatus: z.string(),
});

export const ticketMessageSchema = z.object({
  id: z.uuid(),
  /** The requester sees "requester" or "staff" only; staff identities are not exposed. */
  authorRole: z.enum(['requester', 'staff']),
  body: z.string(),
  attachment: ticketAttachmentSchema.nullable(),
  createdAt: z.string(),
});
export type TicketMessageDto = z.infer<typeof ticketMessageSchema>;

export const ticketSchema = z.object({
  id: z.uuid(),
  category: z.enum(TICKET_CATEGORIES),
  subject: z.string(),
  status: z.enum(TICKET_STATUSES),
  campaignId: z.uuid().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  resolvedAt: z.string().nullable(),
  version: z.number().int(),
});
export type TicketDto = z.infer<typeof ticketSchema>;

export const ticketDetailSchema = ticketSchema.extend({ messages: z.array(ticketMessageSchema) });
export type TicketDetailDto = z.infer<typeof ticketDetailSchema>;

// ───────────── Referrals (MS §44; rewards FEATURE_GATED by referrals.rewards) ─────────────

export const REFERRAL_CODE_RE = /^[A-Z0-9]{8}$/;
/** A new account may claim a referral code within this many days of registering (chosen). */
export const REFERRAL_CLAIM_WINDOW_DAYS = 7;

export const claimReferralSchema = z.strictObject({
  code: z
    .string()
    .trim()
    .transform((c) => c.toUpperCase())
    .pipe(z.string().regex(/^[A-Z0-9]{6,20}$/, 'Enter a valid referral code.')),
});

export const referralSummarySchema = z.object({
  code: z.string(),
  shareLink: z.string(),
  attributedCount: z.number().int(),
  rewards: z.object({ status: z.literal('feature_gated'), flag: z.literal('referrals.rewards') }),
});
export type ReferralSummaryDto = z.infer<typeof referralSummarySchema>;

// ───────────── Leaderboard (MS §44 opt-in leaderboard) ─────────────

export const leaderboardSchema = z.object({
  status: z.literal('unavailable'),
  reason: z.string(),
  optedInCreators: z.number().int(),
  entries: z.array(z.never()),
});
export type LeaderboardDto = z.infer<typeof leaderboardSchema>;
