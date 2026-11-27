import { PRIVILEGED_PLATFORM_ROLES } from '@clipx/contracts';
import type { AppContext } from '../context';

/**
 * Audit actors who are platform staff (a privileged platform role) and NOT members of the
 * organization whose feed is being shown. Brand-facing feeds render them as "Platform team"
 * without an id, like support replies: reviewer and moderator identities stay private.
 */
export async function platformStaffActorIds(
  db: AppContext['db'],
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
