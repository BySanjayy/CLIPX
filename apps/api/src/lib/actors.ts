import { PRIVILEGED_PLATFORM_ROLES } from '@clipx/contracts';
import type { AppContext } from '../context';

type Db = AppContext['db'];

/** How platform staff appear in brand-facing feeds (like support replies): no id, no name. */
export const PLATFORM_TEAM_NAME = 'Platform team';
/** Brand-facing fallback for a creator with neither a public display name nor a handle. */
export const CREATOR_FALLBACK_NAME = 'Creator';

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

export type FeedActor =
  /** No user on the row (worker job), or an automatic step (actorType 'system'). */
  | { kind: 'none' }
  /** Platform staff: rendered as "Platform team" with no id. */
  | { kind: 'staff' }
  /** A business identity (member, or member of a related agency/client) or a creator. */
  | { kind: 'person'; userId: string; displayName: string | null };

/**
 * Who a brand-facing feed (organization or campaign activity) may name for each audit row
 * (D-032 F2/F3; D-036 R-2, P-4). The raw actor stays in audit_logs (restricted audit trail).
 *
 * - actorType 'admin': always "Platform team", also after the person lost the staff role or
 *   joined the organization (P-4: former staff stay masked for their past admin actions).
 * - actorType 'system': an automatic step; no person is named even when a user triggered it
 *   (the C4 funding step carries the approving reviewer's id).
 * - Current platform staff who are not members of the organization: "Platform team".
 * - Members of the organization, and members of an organization linked to it by an agency
 *   relationship (either side, any status): their account display name. These are business
 *   identities the organization deals with directly.
 * - Anyone else (creators joining, leaving, applying, declining; former members): the public
 *   creator profile name, else the handle, else "Creator". Never the private account name.
 */
export async function brandFeedActors(
  db: Db,
  organizationId: string,
  rows: readonly AuditActorRef[],
): Promise<(row: AuditActorRef) => FeedActor> {
  const named = (r: AuditActorRef) =>
    !!r.actorUserId && r.actorType !== 'admin' && r.actorType !== 'system';
  const ids = [...new Set(rows.filter(named).map((r) => r.actorUserId!))];
  const [staffIds, affiliated, profiles] = ids.length
    ? await Promise.all([
        platformStaffActorIds(db, ids, organizationId),
        db.organizationMember.findMany({
          where: {
            userId: { in: ids },
            OR: [
              { organizationId },
              { organization: { agencyClients: { some: { clientOrgId: organizationId } } } },
              { organization: { clientOf: { some: { agencyOrgId: organizationId } } } },
            ],
          },
          select: { userId: true, user: { select: { displayName: true } } },
        }),
        db.creatorProfile.findMany({
          where: { userId: { in: ids } },
          select: { userId: true, displayName: true, handle: true },
        }),
      ])
    : [new Set<string>(), [], []];
  const accountName = new Map(affiliated.map((m) => [m.userId, m.user.displayName]));
  const publicName = new Map(
    profiles.map((p) => [p.userId, p.displayName?.trim() || p.handle || null]),
  );
  return (row) => {
    if (!row.actorUserId) return { kind: 'none' };
    if (row.actorType === 'admin') return { kind: 'staff' };
    if (row.actorType === 'system') return { kind: 'none' };
    const userId = row.actorUserId;
    if (staffIds.has(userId)) return { kind: 'staff' };
    if (accountName.has(userId)) {
      return { kind: 'person', userId, displayName: accountName.get(userId) ?? null };
    }
    return { kind: 'person', userId, displayName: publicName.get(userId) ?? CREATOR_FALLBACK_NAME };
  };
}
