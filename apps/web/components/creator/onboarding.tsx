'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import type { CreatorPreferencesDto, OnboardingDto, OnboardingStepDto } from '@clipx/contracts';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Field,
  Input,
  Progress,
  Select,
  Skeleton,
  cn,
} from '@clipx/ui';
import { api, ApiError } from '@/lib/api';
import { countryName, platformList } from '@/components/marketplace/format';
import { errorText } from '@/components/marketplace/hooks';
import { useMe } from '../use-me';
import { ReferralAutoClaim } from '../referral-claim';
import { PlatformConnections } from './platform-connections';
import {
  PreferenceFields,
  toPreferenceBody,
  toPreferenceValues,
  type PreferenceValues,
} from './preferences';
import {
  ProfileFields,
  toProfileBody,
  toProfileValues,
  useCreatorProfile,
  validateProfile,
  type ProfileValues,
} from './profile';
import { tagError } from './fields';

const STEP_TITLE: Record<OnboardingStepDto['key'], string> = {
  account: 'Your account',
  profile: 'Creator profile',
  social_accounts: 'Social accounts',
  preferences: 'Preferences',
  recommendations: 'Campaigns for you',
};

const STATUS_TEXT: Record<OnboardingStepDto['status'], string> = {
  completed: 'Done',
  incomplete: 'To do',
  available_later: 'Available later',
  simulated: 'Simulated (test only)',
};

const COUNTRIES = ['IN', 'AE', 'AU', 'BD', 'CA', 'DE', 'GB', 'LK', 'MY', 'NP', 'SA', 'SG', 'US'];

type Complete = (step: number, data: Record<string, unknown>) => Promise<void>;

interface StepProps {
  complete: Complete;
  busy: boolean;
  fieldErrors: Record<string, string>;
}

function StepActions({
  busy,
  label,
  children,
}: {
  busy: boolean;
  label: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap gap-2 pt-2">
      <Button type="submit" className="h-11" loading={busy}>
        {label}
      </Button>
      {children}
    </div>
  );
}

function AccountStep({ complete, busy, fieldErrors }: StepProps) {
  const id = useId();
  const profile = useCreatorProfile();
  const [name, setName] = useState('');
  const [country, setCountry] = useState('IN');
  const [phone, setPhone] = useState('');
  const [terms, setTerms] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    const a = profile.data?.account;
    if (!a) return;
    setName(a.name);
    setCountry(a.countryCode || 'IN');
    setPhone(a.phoneE164 ?? '');
  }, [profile.data]);
  const all = { ...errors, ...fieldErrors };
  const countries = COUNTRIES.includes(country) ? COUNTRIES : [country, ...COUNTRIES];
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Enter your name.';
    if (phone.trim() && !/^\+[1-9][0-9]{6,14}$/.test(phone.trim()))
      next.phoneE164 = 'Use international format, for example +919812345678.';
    setErrors(next);
    if (Object.keys(next).length) return;
    void complete(1, {
      name: name.trim(),
      countryCode: country,
      phoneE164: phone.trim() || null,
      ...(terms ? { acceptTerms: true } : {}),
    });
  };
  if (profile.isLoading) return <Skeleton className="h-64" />;
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-sm text-fg-secondary">
        Signed in as <span className="font-medium text-fg">{profile.data?.account.email}</span>. You
        do not need identity or bank details to browse campaigns.
      </p>
      <Field id={`${id}-name`} label="Your name" error={all.name}>
        {(p) => (
          <Input
            {...p}
            className="h-11"
            autoComplete="name"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
      </Field>
      <Field id={`${id}-country`} label="Country" error={all.countryCode}>
        {(p) => (
          <Select
            {...p}
            className="h-11"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
          >
            {countries.map((c) => (
              <option key={c} value={c}>
                {countryName(c)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field
        id={`${id}-phone`}
        label="Phone number (optional)"
        hint="International format, for example +919812345678. Not verified yet."
        error={all.phoneE164}
      >
        {(p) => (
          <Input
            {...p}
            className="h-11"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        )}
      </Field>
      <div>
        <Checkbox
          label={
            <>
              I accept the{' '}
              <Link href="/legal/terms" className="text-primary-ink underline underline-offset-4">
                Terms
              </Link>{' '}
              and{' '}
              <Link href="/legal/privacy" className="text-primary-ink underline underline-offset-4">
                Privacy Policy
              </Link>
              . Needed only if you have not accepted them before.
            </>
          }
          checked={terms}
          onChange={(e) => setTerms(e.target.checked)}
          aria-invalid={all.acceptTerms ? true : undefined}
        />
        {all.acceptTerms && (
          <p role="alert" className="text-xs font-medium text-danger">
            Accept the terms to continue.
          </p>
        )}
      </div>
      <StepActions busy={busy} label="Save and continue" />
    </form>
  );
}

function ProfileStep({ complete, busy, fieldErrors }: StepProps) {
  const profile = useCreatorProfile();
  const [value, setValue] = useState<ProfileValues>(toProfileValues(undefined));
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (profile.data) setValue(toProfileValues(profile.data));
  }, [profile.data]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const v = validateProfile(value);
    setErrors(v);
    if (Object.keys(v).length) return;
    const {
      profilePublic: _p,
      leaderboardOptIn: _l,
      ...data
    } = toProfileBody(value) as Record<string, unknown>;
    void complete(2, data);
  };
  if (profile.isLoading) return <Skeleton className="h-96" />;
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <ProfileFields
        value={value}
        onChange={setValue}
        errors={{ ...errors, ...fieldErrors }}
        showVisibility={false}
      />
      <StepActions busy={busy} label="Save and continue" />
    </form>
  );
}

function SocialStep({ complete, busy, simulated }: StepProps & { simulated: boolean }) {
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void complete(3, simulated ? {} : { skip: true });
      }}
      className="flex flex-col gap-4"
    >
      <p className="text-sm text-fg-secondary">
        Connecting YouTube or Instagram lets CLIPX verify your posts and views. This step is
        optional for now: social integrations are available later, and you can finish setting up
        without them.
      </p>
      <PlatformConnections />
      <StepActions busy={busy} label={simulated ? 'Continue' : 'Skip for now (available later)'} />
    </form>
  );
}

function PreferencesStep({ complete, busy, fieldErrors }: StepProps) {
  const prefs = useQuery({
    queryKey: ['creator-preferences'],
    queryFn: () => api<CreatorPreferencesDto>('/creators/me/preferences'),
  });
  const [value, setValue] = useState<PreferenceValues>(toPreferenceValues(undefined));
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (prefs.data) setValue(toPreferenceValues(prefs.data));
  }, [prefs.data]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!value.categories.length && !value.platforms.length && !value.contentTypes.length)
      next.categories = 'Select at least one category, platform or content type.';
    const l = tagError(value.languages, 'languages');
    if (l) next.languages = l;
    setErrors(next);
    if (Object.keys(next).length) return;
    void complete(4, toPreferenceBody(value));
  };
  if (prefs.isLoading) return <Skeleton className="h-96" />;
  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4">
      <p className="text-sm text-fg-secondary">
        Pick what you like to make. We use this only to suggest campaigns.
      </p>
      <PreferenceFields value={value} onChange={setValue} errors={{ ...errors, ...fieldErrors }} />
      <StepActions busy={busy} label="Save and continue" />
    </form>
  );
}

interface Recommendation {
  id: string;
  title: string;
  brand: { name: string } | null;
  organizationName: string;
  platforms: string[];
  matchedOn: string[];
}

function RecommendationsStep({
  busy,
  onFinish,
  canFinish,
}: StepProps & { onFinish: () => Promise<void>; canFinish: boolean }) {
  const recs = useQuery({
    queryKey: ['recommendations'],
    queryFn: () =>
      api<{ items: Recommendation[]; basis: 'preferences' | 'preferences_not_set' }>(
        '/creators/me/recommendations?limit=5',
      ),
  });
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void onFinish();
      }}
      className="flex flex-col gap-4"
    >
      <p className="text-sm text-fg-secondary">
        Live campaigns that match your preferences right now.
      </p>
      {recs.isLoading ? (
        <Skeleton className="h-32" />
      ) : recs.error ? (
        <Alert tone="danger">{errorText(recs.error, 'Suggestions could not be loaded.')}</Alert>
      ) : !recs.data?.items.length ? (
        <EmptyState
          title="No matching campaigns yet"
          description={
            recs.data?.basis === 'preferences_not_set'
              ? 'Set your preferences to get suggestions.'
              : 'Nothing live matches your preferences at the moment. Browse everything in Discover.'
          }
        />
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
          {recs.data.items.map((r) => (
            <li key={r.id} className="p-3">
              <Link
                href={`/creator/campaigns/${r.id}`}
                className="text-sm font-semibold text-fg hover:underline"
              >
                {r.title}
              </Link>
              <p className="text-xs text-fg-muted">
                {r.brand?.name ?? r.organizationName}
                {r.platforms.length
                  ? ` · ${platformList(r.platforms as Parameters<typeof platformList>[0])}`
                  : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
      {!canFinish && (
        <p className="text-sm text-fg-secondary">
          Finish steps 1, 2 and 4 first. Step 3 can wait until social integrations launch.
        </p>
      )}
      <StepActions busy={busy} label="Finish setup" />
    </form>
  );
}

/** MS §12 creator onboarding over /creators/me/onboarding; step 3 is skippable until Phase 3. */
export function Onboarding() {
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  const isCreator = !!me.data?.platformRoles.includes('creator');
  useEffect(() => {
    if (me.data === null) router.replace('/login?next=%2Fonboarding');
  }, [me.data, router]);
  const state = useQuery({
    queryKey: ['onboarding'],
    enabled: isCreator,
    queryFn: () => api<OnboardingDto>('/creators/me/onboarding'),
  });
  const [active, setActive] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [announce, setAnnounce] = useState('');

  const handleError = (e: unknown) => {
    if (e instanceof ApiError) {
      setFieldErrors(
        Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [k.replace(/^data\./, ''), v])),
      );
      setProblem(e.message);
    } else setProblem('Something went wrong. Please try again.');
  };

  const step = useMutation({
    mutationFn: (v: { step: number; data: Record<string, unknown> }) =>
      api<OnboardingDto>('/creators/me/onboarding/complete-step', { method: 'POST', body: v }),
  });
  const finish = useMutation({
    mutationFn: () => api<OnboardingDto>('/creators/me/onboarding/finish', { method: 'POST' }),
  });

  const complete: Complete = async (n, data) => {
    setProblem(null);
    setFieldErrors({});
    try {
      const s = await step.mutateAsync({ step: n, data });
      qc.setQueryData(['onboarding'], s);
      void qc.invalidateQueries({ queryKey: ['creator-profile'] });
      void qc.invalidateQueries({ queryKey: ['creator-preferences'] });
      void qc.invalidateQueries({ queryKey: ['recommendations'] });
      void qc.invalidateQueries({ queryKey: ['creator-dashboard'] });
      if (n < 5) {
        setActive(n + 1);
        setAnnounce(`Step ${n} saved. Step ${n + 1} of 5.`);
        document.getElementById('onboarding-step-heading')?.focus();
      }
    } catch (e) {
      handleError(e);
      throw e;
    }
  };
  /** Step 5 (recommendations) is recorded, then onboarding is finished. */
  const onFinish = async () => {
    try {
      await complete(5, {});
    } catch {
      return;
    }
    try {
      await finish.mutateAsync();
      void qc.invalidateQueries({ queryKey: ['creator-dashboard'] });
      router.push('/creator');
    } catch (e) {
      handleError(e);
    }
  };
  const safeComplete: Complete = (n, d) => complete(n, d).catch(() => undefined);

  if (me.isLoading || me.data === null) {
    return (
      <div aria-busy="true">
        <span className="sr-only">Loading</span>
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (!isCreator) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold text-fg">Creator setup</h1>
        <Alert tone="info">
          This setup is for creator accounts. Your account works with brand or agency workspaces.
        </Alert>
        <Button asChild className="h-11">
          <Link href="/brand">Go to your workspace</Link>
        </Button>
      </div>
    );
  }

  const s = state.data;
  const current = active ?? s?.currentStep ?? 1;
  const stepInfo = s?.steps.find((x) => x.step === current);
  const doneCount = s?.steps.filter((x) => x.completed).length ?? 0;
  const busy = step.isPending || finish.isPending;
  const props: StepProps = { complete: safeComplete, busy, fieldErrors };

  return (
    <div className="flex flex-col gap-6">
      {/* Onboarding sits outside the app shell, so it claims a stored referral code too (R-3). */}
      {me.data && <ReferralAutoClaim me={me.data} />}
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-fg">Set up your creator profile</h1>
        <p className="text-sm text-fg-secondary">
          Five short steps. You can browse campaigns at any time and come back later.
        </p>
      </div>
      {state.isLoading && <Skeleton className="h-40" />}
      {state.error && (
        <Alert tone="danger" className="flex flex-col items-start gap-3">
          {errorText(state.error, 'Your setup progress could not be loaded.')}
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11"
            onClick={() => void state.refetch()}
          >
            Try again
          </Button>
        </Alert>
      )}
      {s && (
        <>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium text-fg">
              Step {current} of {s.steps.length}
              {s.completed ? ' · Setup finished' : ''}
            </p>
            <Progress value={doneCount} max={s.steps.length} label="Setup progress" />
          </div>
          <nav aria-label="Setup steps">
            <ol className="flex flex-col gap-1">
              {s.steps.map((x) => {
                const reachable = x.step <= Math.max(s.currentStep, current) || x.completed;
                return (
                  <li key={x.step}>
                    <button
                      type="button"
                      disabled={!reachable || busy}
                      aria-current={x.step === current ? 'step' : undefined}
                      onClick={() => {
                        setActive(x.step);
                        setProblem(null);
                        setFieldErrors({});
                      }}
                      className={cn(
                        'flex min-h-11 w-full items-center justify-between gap-3 rounded-control px-3 text-left text-sm disabled:opacity-60',
                        x.step === current
                          ? 'bg-surface-muted font-semibold text-fg'
                          : 'text-fg-secondary hover:bg-surface-muted',
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className={cn(
                            'flex size-6 items-center justify-center rounded-full border text-xs',
                            x.completed ? 'border-success text-success' : 'border-line-control',
                          )}
                        >
                          {x.completed ? <Check className="size-3.5" /> : x.step}
                        </span>
                        {STEP_TITLE[x.key]}
                      </span>
                      <Badge tone={x.completed ? 'success' : 'neutral'}>
                        {STATUS_TEXT[x.status]}
                      </Badge>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          <p aria-live="polite" className="sr-only">
            {announce}
          </p>

          {s.completed && (
            <Alert tone="success" className="flex flex-col items-start gap-2">
              Your setup is finished. You can still change any step.
              <Link href="/creator" className="font-medium text-primary-ink underline">
                Go to your dashboard
              </Link>
            </Alert>
          )}

          <section
            aria-labelledby="onboarding-step-heading"
            className="flex flex-col gap-4 border-t border-line pt-5"
          >
            <h2
              id="onboarding-step-heading"
              tabIndex={-1}
              className="text-lg font-semibold text-fg focus:outline-none"
            >
              {stepInfo ? STEP_TITLE[stepInfo.key] : 'Setup'}
              {stepInfo && !stepInfo.required && (
                <span className="ml-2 text-sm font-normal text-fg-muted">(optional)</span>
              )}
            </h2>
            <div aria-live="polite">{problem && <Alert tone="danger">{problem}</Alert>}</div>
            {current === 1 && <AccountStep {...props} />}
            {current === 2 && <ProfileStep {...props} />}
            {current === 3 && (
              <SocialStep {...props} simulated={s.steps[2]?.status === 'simulated'} />
            )}
            {current === 4 && <PreferencesStep {...props} />}
            {current === 5 && (
              <RecommendationsStep {...props} onFinish={onFinish} canFinish={s.canFinish} />
            )}
          </section>
          <p className="text-center text-sm">
            <Link href="/creator" className="text-fg-secondary underline underline-offset-4">
              Skip setup for now and go to the dashboard
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
