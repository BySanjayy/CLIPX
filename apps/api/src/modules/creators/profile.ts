import type { Request } from 'express';
import {
  ENABLED_PLATFORMS,
  ONBOARDING_STEPS,
  onboardingAccountStepSchema,
  onboardingPreferencesStepSchema,
  onboardingProfileStepSchema,
  onboardingRecommendationsStepSchema,
  onboardingSocialStepSchema,
  type CreatorPreferencesDto,
  type CreatorProfileDto,
  type ExperienceLevel,
  type OnboardingDto,
  type OnboardingStepDto,
  type UpdateCreatorProfile,
} from '@clipx/contracts';
import type { Prisma, Tx } from '@clipx/database';
import type { z } from 'zod';
import type { AppContext } from '../../context';
import { audit } from '../../lib/audit';
import { platformConnections } from '../../lib/capabilities';
import { AppError, iso, parse } from '../../lib/http';
import { recordAcceptances } from '../../lib/legal';
import { assertUsableFile, diff, isUniqueViolation } from './shared';

type PreferenceInput = z.infer<typeof onboardingPreferencesStepSchema>;

/** The creator profile row, created on first use for creators granted the role after signup. */
export async function ensureCreatorProfile(db: Tx, userId: string) {
  const existing = await db.creatorProfile.findUnique({ where: { userId } });
  if (existing) return existing;
  try {
    return await db.creatorProfile.create({ data: { userId } });
  } catch (e) {
    if (isUniqueViolation(e)) return db.creatorProfile.findUniqueOrThrow({ where: { userId } });
    throw e;
  }
}

export async function loadCreatorProfile(ctx: AppContext, userId: string) {
  await ensureCreatorProfile(ctx.db, userId);
  const u = await ctx.db.user.findUniqueOrThrow({
    where: { id: userId },
    include: { creatorProfile: true, profile: true },
  });
  return toProfileDto(u);
}

function toProfileDto(u: {
  email: string;
  displayName: string;
  creatorProfile: {
    userId: string;
    handle: string | null;
    displayName: string | null;
    bio: string | null;
    avatarFileId: string | null;
    niches: string[];
    languages: string[];
    experienceLevel: string | null;
    profilePublic: boolean;
    leaderboardOptIn: boolean;
    onboardingStep: number;
    onboardingCompletedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  } | null;
  profile: { countryCode: string; phoneE164: string | null } | null;
}): CreatorProfileDto {
  const p = u.creatorProfile!;
  return {
    userId: p.userId,
    handle: p.handle,
    displayName: p.displayName,
    bio: p.bio,
    avatarFileId: p.avatarFileId,
    niches: p.niches,
    languages: p.languages,
    experienceLevel: p.experienceLevel as ExperienceLevel | null,
    profilePublic: p.profilePublic,
    leaderboardOptIn: p.leaderboardOptIn,
    onboardingStep: p.onboardingStep,
    onboardingCompletedAt: p.onboardingCompletedAt ? iso(p.onboardingCompletedAt) : null,
    account: {
      email: u.email,
      name: u.displayName,
      countryCode: u.profile?.countryCode ?? 'IN',
      phoneE164: u.profile?.phoneE164 ?? null,
    },
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  };
}

const handleTaken = () =>
  new AppError('CONFLICT', 'This username is already taken.', {
    fields: { handle: 'This username is already taken' },
  });

/** Apply profile changes inside the caller's transaction. Last write wins; every change is audited. */
async function applyProfileChanges(
  tx: Tx,
  req: Request,
  userId: string,
  input: UpdateCreatorProfile,
): Promise<void> {
  const current = await ensureCreatorProfile(tx, userId);
  if (input.avatarFileId) {
    await assertUsableFile(
      tx,
      input.avatarFileId,
      { ownerUserId: userId },
      'avatar',
      'avatarFileId',
    );
  }
  if (input.handle && input.handle !== current.handle) {
    const owner = await tx.creatorProfile.findUnique({
      where: { handle: input.handle },
      select: { userId: true },
    });
    if (owner && owner.userId !== userId) throw handleTaken();
  }
  const { before, after } = diff(current, input);
  if (Object.keys(after).length === 0) return;
  await tx.creatorProfile.update({
    where: { userId },
    data: after as Prisma.CreatorProfileUpdateInput,
  });
  await audit(tx, req, {
    action: 'creator.profile_updated',
    entityType: 'creator_profile',
    entityId: userId,
    before: before as never,
    after: after as never,
  });
}

/** Concurrent claims of one handle: the unique index decides, the loser gets 409. */
async function inProfileTx<T>(ctx: AppContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await ctx.db.$transaction(fn);
  } catch (e) {
    if (isUniqueViolation(e)) throw handleTaken();
    throw e;
  }
}

export async function updateCreatorProfile(
  ctx: AppContext,
  req: Request,
  input: UpdateCreatorProfile,
): Promise<CreatorProfileDto> {
  const userId = req.auth!.userId;
  await inProfileTx(ctx, (tx) => applyProfileChanges(tx, req, userId, input));
  return loadCreatorProfile(ctx, userId);
}

// ───────────── Preferences (MS §12 step 4) ─────────────

function toPreferencesDto(
  p: {
    contentTypes: string[];
    platforms: string[];
    categories: string[];
    languages: string[];
    updatedAt: Date;
  } | null,
): CreatorPreferencesDto {
  return {
    contentTypes: p?.contentTypes ?? [],
    platforms: p?.platforms ?? [],
    categories: p?.categories ?? [],
    languages: p?.languages ?? [],
    updatedAt: p ? iso(p.updatedAt) : null,
  };
}

export async function getPreferences(ctx: AppContext, userId: string) {
  return toPreferencesDto(await ctx.db.creatorPreference.findUnique({ where: { userId } }));
}

async function applyPreferenceChanges(
  tx: Tx,
  req: Request,
  userId: string,
  input: PreferenceInput,
): Promise<void> {
  const current = await tx.creatorPreference.findUnique({ where: { userId } });
  if (input.categories?.length) {
    // R-5: a slug already stored on these preferences stays valid after an administrator
    // deactivates its category (the screen re-sends it; refusing would block every save and
    // dropping it would lose the creator's choice). Only newly added slugs must be active.
    const stored = new Set(current?.categories ?? []);
    const added = input.categories.filter((s) => !stored.has(s));
    const known = added.length
      ? await tx.campaignCategory.findMany({
          where: { slug: { in: added }, isActive: true },
          select: { slug: true },
        })
      : [];
    const knownSet = new Set(known.map((c) => c.slug));
    const unknown = added.filter((s) => !knownSet.has(s));
    if (unknown.length) {
      throw new AppError('VALIDATION_FAILED', 'Some categories do not exist.', {
        fields: { categories: `Unknown category: ${unknown.join(', ')}` },
      });
    }
  }
  const data = {
    ...(input.contentTypes ? { contentTypes: input.contentTypes } : {}),
    ...(input.platforms ? { platforms: input.platforms } : {}),
    ...(input.categories ? { categories: input.categories } : {}),
    ...(input.languages ? { languages: input.languages } : {}),
  };
  const { before, after } = diff(
    current ?? { contentTypes: [], platforms: [], categories: [], languages: [] },
    data,
  );
  if (current && Object.keys(after).length === 0) return;
  await tx.creatorPreference.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
  await audit(tx, req, {
    action: 'creator.preferences_updated',
    entityType: 'creator_preference',
    entityId: userId,
    before: before as never,
    after: after as never,
  });
}

export async function updatePreferences(
  ctx: AppContext,
  req: Request,
  input: PreferenceInput,
): Promise<CreatorPreferencesDto> {
  const userId = req.auth!.userId;
  await ctx.db.$transaction((tx) => applyPreferenceChanges(tx, req, userId, input));
  return getPreferences(ctx, userId);
}

// ───────────── Onboarding (MS §12) ─────────────

/**
 * `creator_profiles.onboarding_step` is the furthest step the creator has passed (next step
 * to show). A step counts as completed only while its data is still valid, so clearing
 * preferences later re-opens step 4. Social connect (step 3) is skippable until Phase 3:
 * its status is `available_later`, or `simulated` when a sandbox connection is active.
 */
export async function onboardingState(ctx: AppContext, userId: string): Promise<OnboardingDto> {
  await ensureCreatorProfile(ctx.db, userId);
  const [u, termsAccepted, social] = await Promise.all([
    ctx.db.user.findUniqueOrThrow({
      where: { id: userId },
      include: { creatorProfile: true, profile: true, creatorPreference: true },
    }),
    ctx.db.legalAcceptance.count({ where: { userId, documentKey: 'terms' } }),
    socialConnectionStatus(ctx, userId),
  ]);
  const cp = u.creatorProfile!;
  const pref = u.creatorPreference;
  const pointer = cp.onboardingStep;
  const valid: Record<number, boolean> = {
    1:
      u.displayName.trim().length > 0 &&
      !!u.profile &&
      /^[A-Z]{2}$/.test(u.profile.countryCode) &&
      termsAccepted > 0,
    2: !!cp.handle && !!cp.displayName,
    3: social === 'simulated',
    4: !!pref && pref.categories.length + pref.platforms.length + pref.contentTypes.length > 0,
    5: true,
  };
  const steps: OnboardingStepDto[] = ONBOARDING_STEPS.map((s) => {
    if (s.step === 3) {
      return { ...s, completed: social === 'simulated', status: social };
    }
    const completed = pointer > s.step && valid[s.step]!;
    return { ...s, completed, status: completed ? 'completed' : 'incomplete' };
  });
  const done = (n: number) => steps[n - 1]!.completed;
  return {
    completed: !!cp.onboardingCompletedAt,
    completedAt: cp.onboardingCompletedAt ? iso(cp.onboardingCompletedAt) : null,
    currentStep: Math.min(pointer, ONBOARDING_STEPS.length),
    canFinish: done(1) && done(2) && done(4),
    steps,
  };
}

/** Step 3 / dashboard status of social connections (D-023: never real account data). */
export async function socialConnectionStatus(
  ctx: AppContext,
  userId: string,
): Promise<'available_later' | 'simulated'> {
  const check = await platformConnections(ctx);
  if (check.kind !== 'sandbox') return 'available_later';
  const r = await check.check(userId, ENABLED_PLATFORMS);
  return r.status === 'simulated_connected' ? 'simulated' : 'available_later';
}

export async function completeOnboardingStep(
  ctx: AppContext,
  req: Request,
  step: number,
  data: Record<string, unknown>,
): Promise<OnboardingDto> {
  const userId = req.auth!.userId;
  const state = await onboardingState(ctx, userId);
  // Guided order: every required step before this one must be complete (3 and 5 are optional).
  const blocking = state.steps.find((s) => s.step < step && s.required && !s.completed);
  if (blocking) {
    throw new AppError('CONFLICT', `Complete step ${blocking.step} first.`, {
      requiredStep: blocking.step,
    });
  }
  await inProfileTx(ctx, async (tx) => {
    const cp = await ensureCreatorProfile(tx, userId);
    switch (step) {
      case 1:
        await applyAccountStep(tx, req, userId, parse(onboardingAccountStepSchema, data));
        break;
      case 2: {
        const input = parse(onboardingProfileStepSchema, data);
        const missing: Record<string, string> = {};
        if (!(input.handle ?? cp.handle)) missing.handle = 'Required';
        if (!(input.displayName ?? cp.displayName)) missing.displayName = 'Required';
        if (Object.keys(missing).length) {
          throw new AppError('VALIDATION_FAILED', 'Choose a username and display name.', {
            fields: missing,
          });
        }
        if (Object.keys(input).length) await applyProfileChanges(tx, req, userId, input);
        break;
      }
      case 3:
        // No social integration before Phase 3: nothing is collected; the step is skipped.
        parse(onboardingSocialStepSchema, data);
        break;
      case 4: {
        const input = parse(onboardingPreferencesStepSchema, data);
        const cur = await tx.creatorPreference.findUnique({ where: { userId } });
        const selected =
          (input.categories ?? cur?.categories ?? []).length +
          (input.platforms ?? cur?.platforms ?? []).length +
          (input.contentTypes ?? cur?.contentTypes ?? []).length;
        if (selected === 0) {
          throw new AppError(
            'VALIDATION_FAILED',
            'Select at least one category, platform or content type.',
            { fields: { categories: 'Select at least one preference' } },
          );
        }
        if (Object.keys(input).length) await applyPreferenceChanges(tx, req, userId, input);
        break;
      }
      case 5:
        parse(onboardingRecommendationsStepSchema, data);
        break;
    }
    // Never moves backwards, also under concurrent step submissions.
    await tx.creatorProfile.updateMany({
      where: { userId, onboardingStep: { lt: step + 1 } },
      data: { onboardingStep: step + 1 },
    });
    await audit(tx, req, {
      action: 'creator.onboarding_step_completed',
      entityType: 'creator_profile',
      entityId: userId,
      metadata: { step, ...(step === 3 ? { skipped: !state.steps[2]!.completed } : {}) },
    });
  });
  return onboardingState(ctx, userId);
}

/** Step 1 (MS §12): name, country, optional phone (unverified), terms if none on record. */
async function applyAccountStep(
  tx: Tx,
  req: Request,
  userId: string,
  input: z.infer<typeof onboardingAccountStepSchema>,
): Promise<void> {
  const accepted = await tx.legalAcceptance.count({ where: { userId, documentKey: 'terms' } });
  if (!accepted && !input.acceptTerms) {
    throw new AppError('VALIDATION_FAILED', 'Accept the terms to continue.', {
      fields: { acceptTerms: 'Required' },
    });
  }
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    include: { profile: true },
  });
  const before = {
    name: user.displayName,
    countryCode: user.profile?.countryCode ?? null,
    phoneE164: user.profile?.phoneE164 ?? null,
  };
  if (input.name && input.name !== user.displayName) {
    await tx.user.update({
      where: { id: userId },
      data: { displayName: input.name, version: { increment: 1 } },
    });
  }
  const phoneChanged =
    input.phoneE164 !== undefined && input.phoneE164 !== (user.profile?.phoneE164 ?? null);
  const profileData = {
    countryCode: input.countryCode,
    ...(phoneChanged ? { phoneE164: input.phoneE164, phoneVerifiedAt: null } : {}),
  };
  await tx.userProfile.upsert({
    where: { userId },
    create: { userId, ...profileData },
    update: profileData,
  });
  if (input.acceptTerms) {
    await recordAcceptances(tx, req, userId, ['terms', 'privacy'], 'creator_onboarding');
  }
  // Phone numbers are personal data: the audit trail records that it changed, not the value.
  const { before: b, after: a } = diff(
    { name: before.name, countryCode: before.countryCode },
    { name: input.name, countryCode: input.countryCode },
  );
  if (Object.keys(a).length || phoneChanged) {
    await audit(tx, req, {
      action: 'creator.account_details_updated',
      entityType: 'user_profile',
      entityId: userId,
      before: b as never,
      after: a as never,
      metadata: { phoneChanged },
    });
  }
}

export async function finishOnboarding(ctx: AppContext, req: Request): Promise<OnboardingDto> {
  const userId = req.auth!.userId;
  const state = await onboardingState(ctx, userId);
  if (state.completed) return state;
  if (!state.canFinish) {
    const incomplete = state.steps.filter((s) => s.required && !s.completed).map((s) => s.step);
    throw new AppError('CONFLICT', `Complete step ${incomplete.join(', ')} first.`, {
      incompleteSteps: incomplete,
    });
  }
  await ctx.db.$transaction(async (tx) => {
    const r = await tx.creatorProfile.updateMany({
      where: { userId, onboardingCompletedAt: null },
      data: { onboardingCompletedAt: new Date() },
    });
    if (r.count > 0) {
      await audit(tx, req, {
        action: 'creator.onboarding_finished',
        entityType: 'creator_profile',
        entityId: userId,
      });
    }
  });
  return onboardingState(ctx, userId);
}

// ───────────── Public profile (MS §44: privacy controls) ─────────────

/**
 * Only profiles the creator made public, of active, email-verified creators. Never the email,
 * phone, country, preferences or onboarding state. Anything else is 404 (no existence leak).
 */
export async function publicProfile(ctx: AppContext, id: string) {
  const u = await ctx.db.user.findFirst({
    where: {
      id,
      status: 'active',
      emailVerifiedAt: { not: null },
      creatorProfile: { is: { profilePublic: true } },
      roles: { some: { revokedAt: null, role: { key: 'creator' } } },
    },
    select: { id: true, creatorProfile: true },
  });
  const p = u?.creatorProfile;
  if (!u || !p) throw new AppError('NOT_FOUND');
  const avatar = p.avatarFileId
    ? await ctx.db.file.findFirst({
        where: { id: p.avatarFileId, deletedAt: null, scanStatus: 'clean' },
        select: { id: true },
      })
    : null;
  return {
    id: u.id,
    handle: p.handle,
    displayName: p.displayName,
    bio: p.bio,
    avatarFileId: avatar?.id ?? null,
    niches: p.niches,
    languages: p.languages,
    experienceLevel: p.experienceLevel as ExperienceLevel | null,
    memberSince: iso(p.createdAt),
  };
}
