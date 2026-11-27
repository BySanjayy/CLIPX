import {
  ENABLED_PLATFORMS,
  ERROR_MESSAGES,
  JOINABLE_STATUSES,
  type CampaignStatus,
  type CampaignVisibility,
  type ErrorCode,
  type JoinBlockerDto,
  type JoinStatus,
  type MembershipStatus,
  type Platform,
} from '@clipx/contracts';
import type { Prisma } from '@clipx/database';
import type { ConnectionResult, PlatformConnectionCheck } from '@clipx/integrations';
import type { AppContext } from '../../context';
import { platformConnections } from '../../lib/capabilities';
import { AppError } from '../../lib/http';

/**
 * MS §17 join validation, shared by open joins, application acceptance, invitation
 * acceptance and the discovery card "joinStatus". Missing data never counts as passing
 * (D-023): unknown follower counts or unverifiable account requirements fail closed.
 */

export interface Blocker {
  code: ErrorCode;
  reason: string;
  message: string;
  details?: Record<string, unknown>;
}

export const blockerError = (b: Blocker) =>
  new AppError(b.code, b.message, { reason: b.reason, ...b.details });

export const toBlockerDto = (b: Blocker | null): JoinBlockerDto | null =>
  b ? { code: b.code, reason: b.reason, message: b.message } : null;

/** The campaign facts the checks need (loaded with platforms + requirements). */
export interface CampaignFacts {
  id: string;
  status: CampaignStatus;
  visibility: CampaignVisibility;
  activeRuleVersionId: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  submissionDeadlineAt: Date | null;
  maxCreators: number | null;
  platforms: Platform[];
  requirements: {
    geoCountries: string[];
    languages: string[];
    minFollowers: number | null;
    accountEligibility: string | null;
  } | null;
}

export const factsInclude = { platforms: true, requirements: true } as const;

export function toFacts(c: {
  id: string;
  status: CampaignStatus;
  visibility: CampaignVisibility;
  activeRuleVersionId: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  submissionDeadlineAt: Date | null;
  maxCreators: number | null;
  platforms: { platform: Platform }[];
  requirements: {
    geoCountries: string[];
    languages: string[];
    minFollowers: number | null;
    accountEligibility: string | null;
  } | null;
}): CampaignFacts {
  return {
    id: c.id,
    status: c.status,
    visibility: c.visibility,
    activeRuleVersionId: c.activeRuleVersionId,
    startsAt: c.startsAt,
    endsAt: c.endsAt,
    submissionDeadlineAt: c.submissionDeadlineAt,
    maxCreators: c.maxCreators,
    platforms: c.platforms.map((p) => p.platform),
    requirements: c.requirements
      ? {
          geoCountries: c.requirements.geoCountries,
          languages: c.requirements.languages,
          minFollowers: c.requirements.minFollowers,
          accountEligibility: c.requirements.accountEligibility,
        }
      : null,
  };
}

/** A creator's facts for the checks, loaded once per request. */
export interface CreatorContext {
  userId: string;
  isCreator: boolean;
  active: boolean;
  countryCode: string | null;
  /** Declared content languages, lowercased. */
  languages: string[];
  preferences: {
    contentTypes: string[];
    platforms: string[];
    categories: string[];
    languages: string[];
  } | null;
  connectionKind: PlatformConnectionCheck['kind'];
  /** Connection status per enabled platform (D-023 port). */
  connections: Map<Platform, ConnectionResult>;
  /** Follower counts per enabled platform: null = unknown (always, until Phase 3). */
  followers: Map<Platform, number | null>;
}

export async function loadCreatorContext(
  ctx: AppContext,
  userId: string,
  conn?: PlatformConnectionCheck,
): Promise<CreatorContext> {
  const check = conn ?? (await platformConnections(ctx));
  const user = await ctx.db.user.findUniqueOrThrow({
    where: { id: userId },
    select: {
      status: true,
      profile: { select: { countryCode: true } },
      creatorProfile: { select: { languages: true } },
      creatorPreference: true,
      roles: { where: { revokedAt: null }, select: { role: { select: { key: true } } } },
    },
  });
  const connections = new Map<Platform, ConnectionResult>();
  const followers = new Map<Platform, number | null>();
  for (const p of ENABLED_PLATFORMS) {
    connections.set(p, await check.check(userId, [p]));
    followers.set(p, await check.followerCount(userId, p));
  }
  const pref = user.creatorPreference;
  return {
    userId,
    isCreator: user.roles.some((r) => r.role.key === 'creator') && !!user.creatorProfile,
    active: user.status === 'active',
    countryCode: user.profile?.countryCode?.trim().toUpperCase() || null,
    languages: (user.creatorProfile?.languages ?? []).map((l) => l.trim().toLowerCase()),
    preferences: pref
      ? {
          contentTypes: pref.contentTypes,
          platforms: pref.platforms,
          categories: pref.categories,
          languages: pref.languages.map((l) => l.trim().toLowerCase()),
        }
      : null,
    connectionKind: check.kind,
    connections,
    followers,
  };
}

/** Enabled platforms on which the creator has a connection (never "unknown = connected"). */
export const connectedPlatforms = (c: CreatorContext): Platform[] =>
  [...c.connections.entries()].filter(([, r]) => r.status !== 'not_connected').map(([p]) => p);

const NOT_ACCEPTING = 'This campaign is not accepting creators right now.';

/** MS §17 "campaign status" + "campaign availability". */
export function campaignAvailability(f: CampaignFacts, now = new Date()): Blocker | null {
  const block = (reason: string, message: string): Blocker => ({
    code: 'CAMPAIGN_NOT_ACTIVE',
    reason,
    message,
  });
  if (!JOINABLE_STATUSES.includes(f.status)) return block('status', NOT_ACCEPTING);
  if (!f.activeRuleVersionId)
    return block('rules_unpublished', 'This campaign has no published rules yet.');
  if (f.startsAt && f.startsAt > now)
    return block('not_started', 'This campaign has not started yet.');
  if (f.endsAt && f.endsAt <= now) return block('ended', 'This campaign has ended.');
  if (f.submissionDeadlineAt && f.submissionDeadlineAt <= now) {
    return block('submissions_closed', 'Submissions for this campaign are closed.');
  }
  return null;
}

const notEligible = (reason: string, message: string, details?: Record<string, unknown>) =>
  ({ code: 'CREATOR_NOT_ELIGIBLE', reason, message, details }) satisfies Blocker;

/** Requirements that need account data nobody has until Phase 3 social integrations. */
function accountRequirementBlocker(
  f: CampaignFacts,
  knownFollowers: (p: Platform) => number | null,
): Blocker | null {
  const req = f.requirements;
  if (!req) return null;
  const unavailable = () =>
    notEligible(
      'account_data_unavailable',
      'This campaign has account requirements that cannot be verified yet: account data is unavailable.',
    );
  if (req.minFollowers !== null && req.minFollowers > 0) {
    const meets = f.platforms.some((p) => {
      const n = knownFollowers(p);
      return n !== null && n >= req.minFollowers!;
    });
    if (!meets) return unavailable();
  }
  if (req.accountEligibility && req.accountEligibility.trim() !== '') return unavailable();
  return null;
}

function capacityBlocker(f: CampaignFacts, activeMembers: number): Blocker | null {
  if (f.maxCreators !== null && activeMembers >= f.maxCreators) {
    return notEligible('capacity', 'This campaign has reached its creator limit.', {
      maxCreators: f.maxCreators,
    });
  }
  return null;
}

export interface EligibilityResult {
  blocker: Blocker | null;
  /** Snapshot stored on the membership (`join_check`). */
  snapshot: Prisma.InputJsonObject;
}

/** No platform of the campaign is enabled for launch (TikTok/Facebook/X are off, REQ-18.04). */
function unsupportedPlatformBlocker(f: CampaignFacts): Blocker | null {
  if (f.platforms.some((p) => (ENABLED_PLATFORMS as readonly string[]).includes(p))) return null;
  return {
    code: 'UNSUPPORTED_PLATFORM',
    reason: 'platform_unavailable',
    message: 'This campaign only uses platforms that are not available yet.',
  };
}

/**
 * Creator-side MS §17 checks in a fixed order: creator status, platform connection,
 * geography, content eligibility (declared languages), account requirements, capacity.
 */
export function evaluateCreator(
  f: CampaignFacts,
  c: CreatorContext,
  activeMembers: number,
  now = new Date(),
): EligibilityResult {
  const enabled = f.platforms.filter((p) => (ENABLED_PLATFORMS as readonly string[]).includes(p));
  const connected = connectedPlatforms(c).filter((p) => enabled.includes(p));
  const used: ConnectionResult = (connected.length && c.connections.get(connected[0]!)) || {
    status: 'not_connected',
    source: 'none',
  };
  const source = used.source;
  const req = f.requirements;
  const snapshot: Prisma.InputJsonObject = {
    checkedAt: now.toISOString(),
    campaign: { status: f.status, visibility: f.visibility, ruleVersionId: f.activeRuleVersionId },
    creator: { active: c.active },
    platformConnection: {
      status: used.status,
      source,
      simulated: source === 'sandbox',
      checkKind: c.connectionKind,
      platforms: connected,
    },
    geography: { required: req?.geoCountries ?? [], creatorCountry: c.countryCode },
    content: { requiredLanguages: req?.languages ?? [], creatorLanguages: c.languages },
    accountData: {
      minFollowers: req?.minFollowers ?? null,
      accountEligibility: !!req?.accountEligibility,
      followerData: 'unavailable',
    },
    capacity: { maxCreators: f.maxCreators, activeMembers },
  };
  const result = (blocker: Blocker | null) => ({ blocker, snapshot });

  if (!c.active) {
    return result(notEligible('account_inactive', 'The creator account is not active.'));
  }
  const unsupported = unsupportedPlatformBlocker(f);
  if (unsupported) return result(unsupported);
  if (!connected.length) {
    return result({
      code: 'SOCIAL_ACCOUNT_NOT_CONNECTED',
      reason: 'platform_connection',
      message: ERROR_MESSAGES.SOCIAL_ACCOUNT_NOT_CONNECTED!,
      details: { platforms: enabled },
    });
  }
  if (
    req &&
    req.geoCountries.length &&
    (!c.countryCode || !req.geoCountries.includes(c.countryCode))
  ) {
    return result(
      notEligible('geography', 'This campaign is not available in your country.', {
        allowedCountries: req.geoCountries,
      }),
    );
  }
  if (req && req.languages.length) {
    const wanted = req.languages.map((l) => l.trim().toLowerCase());
    if (!wanted.some((l) => c.languages.includes(l))) {
      return result(
        notEligible(
          'content_language',
          'This campaign needs content in a language that is not on your creator profile.',
          { languages: req.languages },
        ),
      );
    }
  }
  const account = accountRequirementBlocker(f, (p) =>
    connected.includes(p) ? (c.followers.get(p) ?? null) : null,
  );
  if (account) return result(account);
  return result(capacityBlocker(f, activeMembers));
}

export const removedBlocker = (): Blocker =>
  notEligible('removed', 'You were removed from this campaign and cannot rejoin it.');

export interface ViewerCampaignState {
  membership: MembershipStatus | null;
  pendingApplication: boolean;
  assignedInvitation: boolean;
}

/** Primary action for the viewer (MS §10.4), from backend facts only. */
export function joinStatusFor(
  f: CampaignFacts,
  viewer: CreatorContext | null,
  state: ViewerCampaignState,
  activeMembers: number,
  now = new Date(),
): { joinStatus: JoinStatus; joinBlocker: JoinBlockerDto | null } {
  const out = (joinStatus: JoinStatus, b: Blocker | null = null) => ({
    joinStatus,
    joinBlocker: toBlockerDto(b),
  });
  if (state.membership === 'ACTIVE') return out('joined');
  const availability = campaignAvailability(f, now);
  if (availability) return out('not_accepting', availability);
  if (!viewer) {
    const b =
      unsupportedPlatformBlocker(f) ??
      accountRequirementBlocker(f, () => null) ??
      capacityBlocker(f, activeMembers);
    return b ? out('not_eligible', b) : out('sign_in_required');
  }
  if (!viewer.isCreator) {
    return out('not_eligible', {
      code: 'PERMISSION_DENIED',
      reason: 'creator_account_required',
      message: 'Only creator accounts can join campaigns.',
    });
  }
  if (state.membership === 'REMOVED') return out('not_eligible', removedBlocker());
  if (state.pendingApplication) return out('application_pending');
  if (f.visibility === 'PRIVATE' && !state.assignedInvitation) {
    return out('not_eligible', {
      code: 'NOT_FOUND',
      reason: 'invitation_required',
      message: 'This private campaign needs an invitation.',
    });
  }
  const { blocker } = evaluateCreator(f, viewer, activeMembers, now);
  if (blocker) return out('not_eligible', blocker);
  if (f.visibility === 'APPLICATION_ONLY') return out('application_required');
  return out(f.visibility === 'PRIVATE' ? 'invited' : 'eligible_to_join');
}
