import {
  JOINABLE_STATUSES,
  isGatedNotificationType,
  type NotificationType,
} from '@clipx/contracts';
import { Prisma, type Tx } from './client';

/**
 * In-app notifications and their email (MS §41), shared by the API and the worker so both
 * deliver through one code path: preferences, gated types and dedupe behave identically
 * whether a person or a job caused the event (R-8).
 */
export interface NotifyInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  /** UI routing data only (ids, paths). */
  data?: Prisma.InputJsonValue;
  /** Unique per user: the same event never notifies twice (replay-safe). */
  dedupeKey: string;
}

/**
 * Create the in-app notification and queue the email in the caller's transaction,
 * honouring the user's preferences. Idempotent by (userId, dedupeKey).
 */
export async function notify(tx: Tx, input: NotifyInput): Promise<void> {
  // Gated types (acceptance criterion 21) are never delivered: no row, no email.
  if (isGatedNotificationType(input.type)) return;
  const pref = await tx.notificationPreference.findUnique({
    where: { userId_type: { userId: input.userId, type: input.type } },
  });
  const inApp = pref?.inApp ?? true;
  const email = pref?.email ?? true;
  // The row is the dedupe record for BOTH channels: it is always written (hidden via
  // deletedAt when in-app is off), and email is queued only when the row is new, so a
  // replayed event never sends a second email.
  const res = await tx.notification.createMany({
    data: [
      {
        userId: input.userId,
        type: input.type,
        title: input.title.slice(0, 160),
        body: input.body.slice(0, 1000),
        data: input.data ?? {},
        dedupeKey: input.dedupeKey.slice(0, 200),
        deletedAt: inApp ? null : new Date(),
      },
    ],
    skipDuplicates: true,
  });
  if (res.count > 0 && email) {
    await tx.outboxEvent.create({
      data: {
        topic: 'email.notification',
        aggregateType: 'user',
        aggregateId: input.userId,
        payload: {
          type: input.type,
          title: input.title.slice(0, 160),
          body: input.body.slice(0, 1000),
          dedupeKey: input.dedupeKey,
        },
      },
    });
  }
}

// ───────────── Set-based fan-out to many users (F4) ─────────────

/**
 * Recipients per fan-out statement. One statement writes the notification rows of a whole
 * batch and queues their emails, so an event for N users costs floor(N / 500) + 1 round trips
 * instead of three per user, and no single statement grows with the audience.
 */
export const NOTIFY_BATCH_SIZE = 500;

/**
 * Interactive-transaction options for a state change that carries a fan-out. Prisma's default
 * timeout is 5 s. One batch of NOTIFY_BATCH_SIZE is one round trip of about 25 ms on the test
 * database (5,001 members: 11 statements, about 0.25 s in all), so 60 s covers audiences in the
 * hundreds of thousands even on a much slower link, and still ends a transaction that is stuck.
 */
export const FAN_OUT_TX = { maxWait: 5_000, timeout: 60_000 } as const;

export interface FanOutResult {
  /** Users the event applies to (counted whether or not they were already notified). */
  recipients: number;
  /** Notification rows written by this call (0 for a replay of the same event). */
  notified: number;
  /** Notification emails queued by this call. */
  emailed: number;
}

interface FanOutSource {
  /**
   * One keyset page: a SELECT returning `cursor_id uuid` (unique, ascending, greater than
   * `after`, at most `limit` rows) plus whatever `recipients` needs. Its row count and last
   * `cursor_id` drive the loop.
   */
  page(after: string, limit: number): Prisma.Sql;
  /**
   * The users to notify, selected from the CTE `page`: `user_id uuid, data jsonb,
   * dedupe_key text`. May drop page rows (e.g. after re-checking them under a row lock).
   */
  recipients: Prisma.Sql;
}

interface FanOutRow {
  scanned: number;
  last: string | null;
  recipients: number;
  notified: number;
  emailed: number;
}

const NIL_UUID = '00000000-0000-0000-0000-000000000000';

/**
 * notify() for a set of users, in the caller's transaction, NOTIFY_BATCH_SIZE at a time. Each
 * batch is ONE statement:
 * - `ins` inserts the notification rows (INSERT ... SELECT ... ON CONFLICT DO NOTHING
 *   RETURNING), reading notification_preferences in the same statement: the row is always
 *   written as the dedupe record for both channels and hidden (deleted_at) when in-app is off;
 * - `mail` queues `email.notification` only for rows `ins` really inserted and whose user has
 *   email on, so a replay or a concurrent run never sends a second email.
 * Gated types are never delivered. Same rows, payloads and rules as notify() (the email payload
 * carries the stored dedupe key, which is the whole key for every key up to 200 characters).
 */
async function fanOut(
  tx: Tx,
  notice: { type: NotificationType; title: string; body: string },
  source: FanOutSource,
): Promise<FanOutResult> {
  const total: FanOutResult = { recipients: 0, notified: 0, emailed: 0 };
  if (isGatedNotificationType(notice.type)) return total;
  const type = notice.type;
  const title = notice.title.slice(0, 160);
  const body = notice.body.slice(0, 1000);
  let after = NIL_UUID;
  for (;;) {
    const rows = await tx.$queryRaw<FanOutRow[]>(Prisma.sql`
      WITH page AS MATERIALIZED (${source.page(after, NOTIFY_BATCH_SIZE)}),
      batch AS MATERIALIZED (${source.recipients}),
      ins AS (
        INSERT INTO notifications (id, user_id, type, title, body, data, dedupe_key, deleted_at)
        SELECT gen_random_uuid(), b.user_id, ${type}::text, ${title}::text, ${body}::text,
               b.data, left(b.dedupe_key, 200),
               CASE WHEN COALESCE(p.in_app, true) THEN NULL ELSE now() END
          FROM batch b
          LEFT JOIN notification_preferences p
            ON p.user_id = b.user_id AND p.type = ${type}::text
        ON CONFLICT (user_id, dedupe_key) DO NOTHING
        RETURNING user_id, dedupe_key
      ),
      mail AS (
        INSERT INTO outbox_events (id, topic, aggregate_type, aggregate_id, payload)
        SELECT gen_random_uuid(), 'email.notification', 'user', n.user_id::text,
               jsonb_build_object('type', ${type}::text, 'title', ${title}::text,
                                  'body', ${body}::text, 'dedupeKey', n.dedupe_key::text)
          FROM ins n
          LEFT JOIN notification_preferences p
            ON p.user_id = n.user_id AND p.type = ${type}::text
         WHERE COALESCE(p.email, true)
        RETURNING 1
      )
      SELECT (SELECT count(*)::int FROM page) AS scanned,
             (SELECT cursor_id::text FROM page ORDER BY cursor_id DESC LIMIT 1) AS last,
             (SELECT count(*)::int FROM batch) AS recipients,
             (SELECT count(*)::int FROM ins) AS notified,
             (SELECT count(*)::int FROM mail) AS emailed`);
    const r = rows[0];
    if (!r) break;
    total.recipients += r.recipients;
    total.notified += r.notified;
    total.emailed += r.emailed;
    if (r.scanned < NOTIFY_BATCH_SIZE || !r.last) break;
    after = r.last;
  }
  return total;
}

export interface CampaignNotice {
  type: NotificationType;
  title: string;
  body: string;
  dedupeKey: string;
}

/**
 * Notify every ACTIVE creator member of a campaign (one dedupe key per event), set-based and
 * bounded (F4). Pages follow the (campaign_id, creator_id) unique index.
 */
export async function notifyCampaignMembers(
  tx: Tx,
  campaign: { id: string; slug: string },
  notice: CampaignNotice,
): Promise<FanOutResult> {
  const data = JSON.stringify({ campaignId: campaign.id, slug: campaign.slug });
  return fanOut(tx, notice, {
    page: (after, limit) => Prisma.sql`
      SELECT m.creator_id AS cursor_id
        FROM campaign_members m
       WHERE m.campaign_id = ${campaign.id}::uuid
         AND m.status = 'ACTIVE'
         AND m.creator_id > ${after}::uuid
       ORDER BY m.creator_id
       LIMIT ${limit}`,
    recipients: Prisma.sql`
      SELECT cursor_id AS user_id, ${data}::jsonb AS data, ${notice.dedupeKey}::text AS dedupe_key
        FROM page`,
  });
}

/**
 * C10/C11 "Campaign ending" notice: the same text and dedupe key whether the brand closes
 * submissions or the deadline job does. `version` is the campaign version after the change.
 */
export function submissionsClosedNotice(
  c: { id: string; title: string },
  version: number,
): CampaignNotice {
  return {
    type: 'campaign_ending',
    title: 'Campaign submissions closed',
    body: `"${c.title}" is no longer accepting new submissions.`,
    dedupeKey: `campaign_ending:${c.id}:v${version}`,
  };
}

// ───────────── Assigned private-campaign invitations (F2) ─────────────

/** The "You are invited" notice; its dedupe key is `campaign_invitation:<invitationId>`. */
export function campaignInvitationNotice(c: { title: string }) {
  return {
    type: 'campaign_invitation',
    title: 'You are invited to a private campaign',
    body: `You were invited to join "${c.title}".`,
  } as const satisfies Omit<CampaignNotice, 'dedupeKey'>;
}

/**
 * Tell invited creators about invitations they can use (F2). An ASSIGNED invitation is usable
 * only while its private campaign is joinable (JOINABLE_STATUSES), which is also when the
 * creator can see the campaign and when GET /creators/me/invitations lists it; before that the
 * notification would link to a 404. Call it in the transaction that
 * - makes the campaign joinable (C7 activation, C9 resume, C18 reinstate): every PENDING,
 *   unexpired ASSIGNED invitation is announced, or
 * - creates an invitation (`invitationId`): announced at once if the campaign is joinable now.
 *
 * The statement itself checks the campaign row (joinable, PRIVATE, not deleted), so a call for
 * a campaign that is not live notifies nobody. Exactly once per invitation: the notification row
 * keyed `campaign_invitation:<invitationId>` is the record, so repeated pause/resume, a retried
 * job or concurrent workers add nothing. Each batch re-checks its invitations under a row lock
 * (FOR SHARE): one that is revoked, declined, accepted or expired by a concurrent transaction is
 * not announced. Lock order is campaign row, then invitations, as in every other writer.
 */
export async function notifyPendingCampaignInvitations(
  tx: Tx,
  campaign: { id: string; slug: string; title: string },
  opts: { invitationId?: string } = {},
): Promise<FanOutResult> {
  const only = opts.invitationId ? Prisma.sql`AND i.id = ${opts.invitationId}::uuid` : Prisma.empty;
  return fanOut(tx, campaignInvitationNotice(campaign), {
    // At most one PENDING ASSIGNED invitation per (campaign, creator): the partial unique index
    // campaign_invitations_assigned_pending_uniq, which these pages follow.
    page: (after, limit) => Prisma.sql`
      SELECT i.creator_id AS cursor_id, i.id AS invitation_id
        FROM campaign_invitations i
        JOIN campaigns c ON c.id = i.campaign_id
       WHERE i.campaign_id = ${campaign.id}::uuid
         AND i.type = 'ASSIGNED'
         AND i.status = 'PENDING'
         AND i.expires_at > now()
         AND c.deleted_at IS NULL
         AND c.visibility = 'PRIVATE'
         AND c.status::text IN (${Prisma.join([...JOINABLE_STATUSES])})
         ${only}
         AND i.creator_id > ${after}::uuid
       ORDER BY i.creator_id
       LIMIT ${limit}`,
    recipients: Prisma.sql`
      SELECT i.creator_id AS user_id,
             jsonb_build_object('campaignId', i.campaign_id::text,
                                'campaignSlug', ${campaign.slug}::text,
                                'invitationId', i.id::text) AS data,
             'campaign_invitation:' || i.id::text AS dedupe_key
        FROM campaign_invitations i
        JOIN page p ON p.invitation_id = i.id
       WHERE i.status = 'PENDING' AND i.expires_at > now()
         FOR SHARE OF i`,
  });
}
