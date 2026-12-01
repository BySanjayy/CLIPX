import { PRIVILEGED_PLATFORM_ROLES } from '@clipx/contracts';
import type { Prisma } from '@clipx/database';
import type { AppContext } from '../context';

type Db = AppContext['db'];
type Json = Prisma.JsonValue;

/** How platform staff appear in brand-facing feeds (like support replies): no id, no name. */
export const PLATFORM_TEAM_NAME = 'Platform team';
/** Brand-facing fallback for a creator with neither a public display name nor a handle. */
export const CREATOR_FALLBACK_NAME = 'Creator';

/**
 * Actions performed in an admin capacity that can cause an automatic step (D-037 P-6
 * `metadata.causedByAction`). The person behind such a step is always "Platform team" in
 * brand-facing feeds, also after they lost the staff role or joined the organization (P-4).
 * A new admin action that passes `causedBy` to a system audit row must be added here.
 */
export const ADMIN_CAPACITY_ACTIONS: ReadonlySet<string> = new Set([
  'campaign.approved',
  'campaign.rejected',
  'campaign.suspended',
  'campaign.reinstated',
]);

/**
 * Audit actors who are platform staff (a privileged platform role) and NOT members of the
 * organization whose feed is being shown. Brand-facing feeds render them as "Platform team"
 * without an id, like support replies: reviewer and moderator identities stay private.
 */
export async function platformStaffActorIds(
  db: Db,
  actorIds: string[],
  organizationId: string,
): Promise<Set<string>> {
  if (actorIds.length === 0) return new Set();
  const [members, staff] = await Promise.all([
    db.organizationMember.findMany({
      where: { organizationId, userId: { in: actorIds } },
      select: { userId: true },
    }),
    db.userRole.findMany({
      where: {
        userId: { in: actorIds },
        revokedAt: null,
        role: { key: { in: [...PRIVILEGED_PLATFORM_ROLES] } },
      },
      select: { userId: true },
    }),
  ]);
  const memberIds = new Set(members.map((m) => m.userId));
  return new Set(staff.map((s) => s.userId).filter((id) => !memberIds.has(id)));
}

export interface AuditActorRef {
  actorUserId: string | null;
  actorType: string;
}

/** An audit row as a brand-facing feed reads it: the actor plus the stored snapshots. */
export interface AuditFeedRow extends AuditActorRef {
  before: Json | null;
  after: Json | null;
  metadata: Json | null;
}

export type FeedActor =
  /** No user on the row (worker job), or an automatic step (actorType 'system'). */
  | { kind: 'none' }
  /** Platform staff: rendered as "Platform team" with no id. */
  | { kind: 'staff' }
  /** A business identity (member, or member of a related agency/client) or a creator. */
  | { kind: 'person'; userId: string; displayName: string | null };

/** The person whose action caused an automatic step, as a brand-facing feed may name them. */
export type FeedInitiator = { userId: string | null; displayName: string | null };

export interface FeedRowView {
  actor: FeedActor;
  /** Null when the viewer may not see snapshots. Never contains a masked staff user id. */
  before: Json | null;
  after: Json | null;
  /** `initiatedByUserId` is replaced by `initiatedBy` ({@link FeedInitiator}). */
  metadata: Json | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (v: unknown): v is Record<string, Json | undefined> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);

/** Every UUID-shaped string value in a snapshot: the only values that can be a user id. */
function collectIds(value: Json | undefined, into: Set<string>): void {
  if (typeof value === 'string') {
    if (UUID.test(value)) into.add(value.toLowerCase());
  } else if (Array.isArray(value)) {
    for (const v of value) collectIds(v, into);
  } else if (isObject(value)) {
    for (const v of Object.values(value)) collectIds(v, into);
  }
}

/** A copy of a snapshot: a value equal to a hidden user id becomes null, such a key is dropped. */
function withoutIds(value: Json, hidden: ReadonlySet<string>): Json {
  if (hidden.size === 0) return value;
  if (typeof value === 'string') return hidden.has(value.toLowerCase()) ? null : value;
  if (Array.isArray(value)) return value.map((v) => withoutIds(v, hidden));
  if (isObject(value)) {
    const out: Record<string, Json> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined && !hidden.has(k.toLowerCase())) out[k] = withoutIds(v, hidden);
    }
    return out;
  }
  return value;
}

/** The P-6 initiator recorded on a row, if any (a value that is not a user id names nobody). */
function initiatorOf(metadata: Json | null): { userId: string; adminCapacity: boolean } | null {
  if (!isObject(metadata)) return null;
  const { initiatedByUserId: id, causedByAction: cause } = metadata;
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  return {
    userId: id.toLowerCase(),
    adminCapacity: typeof cause === 'string' && ADMIN_CAPACITY_ACTIONS.has(cause),
  };
}

/**
 * What a brand-facing feed (organization or campaign activity) may show for each audit row
 * (D-032 F2/F3; D-036 R-2, P-4; review batch C F1). The raw row stays in audit_logs (restricted
 * audit trail) and is never changed.
 *
 * Actor:
 * - actorType 'admin': always "Platform team", also after the person lost the staff role or
 *   joined the organization (P-4: former staff stay masked for their past admin actions).
 * - actorType 'system': an automatic step; no person is named as the actor.
 * - Current platform staff who are not members of the organization: "Platform team".
 * - Members of the organization, and members of an organization linked to it by an agency
 *   relationship (either side, any status): their account display name. These are business
 *   identities the organization deals with directly.
 * - Anyone else (creators joining, leaving, applying, declining; former members): the public
 *   creator profile name, else the handle, else "Creator". Never the private account name.
 *
 * Snapshots (`before`, `after`, `metadata`; only with `snapshots: true`):
 * - `metadata.initiatedByUserId` (P-6: the person behind an automatic step) is never returned.
 *   `metadata.initiatedBy` replaces it, resolved by the actor rules above: "Platform team" with
 *   no id when the causing action was taken in an admin capacity
 *   ({@link ADMIN_CAPACITY_ACTIONS}; e.g. C4 after an approval) or the initiator is current
 *   staff outside the organization; otherwise the member's or creator's feed identity (e.g.
 *   C22 after a member changed a file).
 * - Any other value equal to the user id of current platform staff outside the organization
 *   becomes null (e.g. `creatorId` when a staff member joined as a creator), so a row shown as
 *   "Platform team" never carries the id next to it.
 */
export async function brandFeedRows(
  db: Db,
  organizationId: string,
  rows: readonly AuditFeedRow[],
  opts: { snapshots: boolean },
): Promise<(row: AuditFeedRow) => FeedRowView> {
  const named = (r: AuditActorRef) =>
    !!r.actorUserId && r.actorType !== 'admin' && r.actorType !== 'system';
  const people = new Set(rows.filter(named).map((r) => r.actorUserId!));
  const snapshotIds = new Set<string>();
  if (opts.snapshots) {
    for (const r of rows) {
      const initiator = initiatorOf(r.metadata);
      if (initiator && !initiator.adminCapacity) people.add(initiator.userId);
      for (const s of [r.before, r.after, r.metadata]) if (s !== null) collectIds(s, snapshotIds);
    }
  }
  const ids = [...people];
  const [staffIds, affiliated, profiles] = await Promise.all([
    platformStaffActorIds(db, [...new Set([...ids, ...snapshotIds])], organizationId),
    ids.length
      ? db.organizationMember.findMany({
          where: {
            userId: { in: ids },
            OR: [
              { organizationId },
              { organization: { agencyClients: { some: { clientOrgId: organizationId } } } },
              { organization: { clientOf: { some: { agencyOrgId: organizationId } } } },
            ],
          },
          select: { userId: true, user: { select: { displayName: true } } },
        })
      : [],
    ids.length
      ? db.creatorProfile.findMany({
          where: { userId: { in: ids } },
          select: { userId: true, displayName: true, handle: true },
        })
      : [],
  ]);
  const accountName = new Map(affiliated.map((m) => [m.userId, m.user.displayName]));
  const publicName = new Map(
    profiles.map((p) => [p.userId, p.displayName?.trim() || p.handle || null]),
  );
  const identify = (userId: string): FeedActor => {
    if (staffIds.has(userId)) return { kind: 'staff' };
    if (accountName.has(userId)) {
      return { kind: 'person', userId, displayName: accountName.get(userId) ?? null };
    }
    return { kind: 'person', userId, displayName: publicName.get(userId) ?? CREATOR_FALLBACK_NAME };
  };
  const actorOf = (row: AuditActorRef): FeedActor => {
    if (!row.actorUserId) return { kind: 'none' };
    if (row.actorType === 'admin') return { kind: 'staff' };
    if (row.actorType === 'system') return { kind: 'none' };
    return identify(row.actorUserId);
  };
  const metadataOf = (metadata: Json | null): Json | null => {
    if (!isObject(metadata) || !('initiatedByUserId' in metadata)) {
      return metadata === null ? null : withoutIds(metadata, staffIds);
    }
    const { initiatedByUserId: _raw, ...rest } = metadata;
    const initiator = initiatorOf(metadata);
    const who = initiator && !initiator.adminCapacity ? identify(initiator.userId) : null;
    const initiatedBy: FeedInitiator | null = !initiator
      ? null
      : who?.kind === 'person'
        ? { userId: who.userId, displayName: who.displayName }
        : { userId: null, displayName: PLATFORM_TEAM_NAME };
    return { ...(withoutIds(rest as Json, staffIds) as Prisma.JsonObject), initiatedBy };
  };
  return (row) => ({
    actor: actorOf(row),
    before: opts.snapshots && row.before !== null ? withoutIds(row.before, staffIds) : null,
    after: opts.snapshots && row.after !== null ? withoutIds(row.after, staffIds) : null,
    metadata: opts.snapshots ? metadataOf(row.metadata) : null,
  });
}
