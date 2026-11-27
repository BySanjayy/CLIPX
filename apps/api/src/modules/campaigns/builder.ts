import {
  BUILDER_STEPS,
  ENABLED_PLATFORMS,
  REWARD_RULE_SCHEMAS,
  type BuilderStep,
  type RewardModel,
} from '@clipx/contracts';
import type { CampaignModel, CampaignRequirementsModel, PrismaClient, Tx } from '@clipx/database';
import { formatInr } from '@clipx/utilities';

/**
 * Campaign builder validation (MS §15, D-027): the eight logical steps are each checked
 * server-side. Autosave accepts partial data; completeness is enforced at submit-for-review.
 */
export interface StepError {
  field: string;
  message: string;
}
export interface StepStatus {
  step: BuilderStep;
  complete: boolean;
  errors: StepError[];
}

export interface BuilderInput {
  campaign: CampaignModel;
  requirements: CampaignRequirementsModel | null;
  platforms: readonly string[];
}

/** BR-205: minimum reward budget comes from the versioned setting, when one exists. */
export const MIN_BUDGET_SETTING = 'campaign.min_reward_budget_minor';

/** Newest `campaign.min_reward_budget_minor` value in paise, or null when not configured. */
export async function minRewardBudgetMinor(tx: Tx | PrismaClient): Promise<{
  minor: bigint;
  testOnly: boolean;
} | null> {
  const row = await tx.platformSetting.findFirst({
    where: { key: MIN_BUDGET_SETTING, effectiveFrom: { lte: new Date() } },
    orderBy: { version: 'desc' },
  });
  const v = row?.value;
  const raw =
    typeof v === 'string' || typeof v === 'number'
      ? String(v)
      : v && typeof v === 'object' && !Array.isArray(v) && 'amountMinor' in v
        ? String((v as { amountMinor: unknown }).amountMinor)
        : null;
  if (!raw || !/^[1-9][0-9]*$/.test(raw)) return null;
  return { minor: BigInt(raw), testOnly: row!.isTestOnly };
}

/** Zod issues for reward rules, keyed `rewardRules.<field>`. */
export function rewardRuleIssues(
  model: RewardModel,
  rules: unknown,
  mode: 'partial' | 'complete',
): { unknownFields: string[]; errors: StepError[] } {
  const schema =
    mode === 'partial' ? REWARD_RULE_SCHEMAS[model].partial() : REWARD_RULE_SCHEMAS[model];
  const r = schema.safeParse(rules);
  if (r.success) return { unknownFields: [], errors: [] };
  const unknownFields: string[] = [];
  const errors: StepError[] = [];
  for (const issue of r.error.issues) {
    if (issue.code === 'unrecognized_keys') {
      unknownFields.push(...issue.keys);
      continue;
    }
    const field = ['rewardRules', ...issue.path.map(String)].join('.');
    errors.push({
      field,
      message: issue.message.endsWith('received undefined') ? 'Required' : issue.message,
    });
  }
  return { unknownFields, errors };
}

const has = (s: string | null | undefined) => typeof s === 'string' && s.trim().length > 0;

/** Money caps in the reward rules that must not exceed the requested budget (step 5). */
const CAP_FIELDS: Record<RewardModel, string[]> = {
  CPM: ['maximumPerSubmissionMinor', 'perCreatorCapMinor'],
  FIXED_PER_POST: ['amountPerPostMinor'],
  RETAINER: ['cycleAmountMinor'],
  REWARD_POOL: [],
};

export function builderStatus(
  input: BuilderInput,
  opts: { now: Date; minBudget: { minor: bigint; testOnly: boolean } | null },
): StepStatus[] {
  const c = input.campaign;
  const req = input.requirements;
  const errors: Record<BuilderStep, StepError[]> = {
    basics: [],
    content_type: [],
    reward_model: [],
    requirements: [],
    budget: [],
    schedule: [],
    visibility: [],
    review: [],
  };

  // Step 1: basic information
  if (!has(c.title) || c.title.trim().length < 3) {
    errors.basics.push({ field: 'title', message: 'Add a campaign title' });
  }
  if (!has(c.shortDescription)) {
    errors.basics.push({ field: 'shortDescription', message: 'Add a short description' });
  }
  if (!has(c.description)) {
    errors.basics.push({ field: 'description', message: 'Add a full description' });
  }

  // Step 2: content type
  if (!c.contentType) {
    errors.content_type.push({ field: 'contentType', message: 'Choose a content type' });
  } else if (c.contentType === 'CUSTOM' && !has(c.customFormatNote)) {
    errors.content_type.push({
      field: 'customFormatNote',
      message: 'Describe the custom content format',
    });
  }

  // Step 3: reward model (exactly one, BR-202)
  let rulesValid = false;
  if (!c.rewardModel) {
    errors.reward_model.push({ field: 'rewardModel', message: 'Choose a reward model' });
  } else {
    const { unknownFields, errors: ruleErrors } = rewardRuleIssues(
      c.rewardModel,
      c.rewardRules,
      'complete',
    );
    for (const f of unknownFields) {
      errors.reward_model.push({
        field: `rewardRules.${f}`,
        message: 'This setting does not belong to the selected reward model',
      });
    }
    errors.reward_model.push(...ruleErrors);
    rulesValid = unknownFields.length === 0 && ruleErrors.length === 0;
  }

  // Step 4: requirements
  if (input.platforms.length === 0) {
    errors.requirements.push({ field: 'platforms', message: 'Choose at least one platform' });
  }
  for (const p of input.platforms) {
    if (!(ENABLED_PLATFORMS as readonly string[]).includes(p)) {
      errors.requirements.push({ field: 'platforms', message: `${p} is not supported yet` });
    }
  }
  if (
    req?.minDurationSeconds != null &&
    req.maxDurationSeconds != null &&
    req.maxDurationSeconds < req.minDurationSeconds
  ) {
    errors.requirements.push({
      field: 'requirements.maxDurationSeconds',
      message: 'Maximum duration must be at least the minimum duration',
    });
  }

  // Step 5: budget (requested only; never confirmed funding, BR-204)
  const budget = c.requestedRewardBudgetMinor;
  if (budget == null) {
    errors.budget.push({ field: 'requestedRewardBudgetMinor', message: 'Set a reward budget' });
  } else {
    if (opts.minBudget && budget < opts.minBudget.minor) {
      errors.budget.push({
        field: 'requestedRewardBudgetMinor',
        message: `The reward budget must be at least ${formatInr(opts.minBudget.minor)}${
          opts.minBudget.testOnly ? ' (test-only minimum)' : ''
        }`,
      });
    }
    if (c.rewardModel && rulesValid) {
      const rules = c.rewardRules as Record<string, unknown>;
      for (const f of CAP_FIELDS[c.rewardModel]) {
        const v = rules[f];
        if (typeof v === 'string' && BigInt(v) > budget) {
          errors.budget.push({
            field: `rewardRules.${f}`,
            message: 'This amount cannot be larger than the reward budget',
          });
        }
      }
    }
  }

  // Step 6: scheduling
  const now = opts.now.getTime();
  if (!c.endsAt) {
    errors.schedule.push({ field: 'endsAt', message: 'Set an end date' });
  } else if (c.endsAt.getTime() <= now) {
    errors.schedule.push({ field: 'endsAt', message: 'The end date must be in the future' });
  }
  if (c.startsAt && c.endsAt && c.endsAt <= c.startsAt) {
    errors.schedule.push({ field: 'endsAt', message: 'The end date must be after the start date' });
  }
  if (c.submissionDeadlineAt) {
    if (c.submissionDeadlineAt.getTime() <= now) {
      errors.schedule.push({
        field: 'submissionDeadlineAt',
        message: 'The submission deadline must be in the future',
      });
    }
    if (c.startsAt && c.submissionDeadlineAt <= c.startsAt) {
      errors.schedule.push({
        field: 'submissionDeadlineAt',
        message: 'The submission deadline must be after the start date',
      });
    }
    if (c.endsAt && c.submissionDeadlineAt > c.endsAt) {
      errors.schedule.push({
        field: 'submissionDeadlineAt',
        message: 'The submission deadline cannot be after the end date',
      });
    }
  }
  if (c.reviewDeadlineAt && c.startsAt && c.reviewDeadlineAt <= c.startsAt) {
    errors.schedule.push({
      field: 'reviewDeadlineAt',
      message: 'The review deadline must be after the start date',
    });
  }

  // Step 7: visibility (always set; default PUBLIC). Nothing else is mandatory.

  // Step 8: review (complete when every other step is complete; acceptances are given at submit)
  const incomplete = BUILDER_STEPS.filter((s) => s !== 'review' && errors[s].length > 0);
  if (incomplete.length > 0) {
    errors.review.push({
      field: 'steps',
      message: `Complete these steps first: ${incomplete.join(', ')}`,
    });
  }

  return BUILDER_STEPS.map((step) => ({
    step,
    complete: errors[step].length === 0,
    errors: errors[step],
  }));
}

export const isBuilderComplete = (steps: StepStatus[]) => steps.every((s) => s.complete);
