'use client';

import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  EXPERIENCE_LEVELS,
  HANDLE_PATTERN,
  RESERVED_HANDLES,
  type CreatorProfileDto,
  type ExperienceLevel,
} from '@clipx/contracts';
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  Select,
  Skeleton,
  Switch,
  Textarea,
  useToast,
} from '@clipx/ui';
import { api, ApiError } from '@/lib/api';
import { errorText } from '@/components/marketplace/hooks';
import { joinTags, splitTags, tagError } from './fields';

export interface ProfileValues {
  handle: string;
  displayName: string;
  bio: string;
  niches: string;
  languages: string;
  experienceLevel: ExperienceLevel | '';
  profilePublic: boolean;
  leaderboardOptIn: boolean;
}

export const EXPERIENCE_LABEL: Record<ExperienceLevel, string> = {
  new: 'New to creating',
  intermediate: 'Posting regularly',
  experienced: 'Experienced creator',
  professional: 'Full-time professional',
};

export const toProfileValues = (p: CreatorProfileDto | undefined): ProfileValues => ({
  handle: p?.handle ?? '',
  displayName: p?.displayName ?? '',
  bio: p?.bio ?? '',
  niches: joinTags(p?.niches ?? []),
  languages: joinTags(p?.languages ?? []),
  experienceLevel: p?.experienceLevel ?? '',
  profilePublic: p?.profilePublic ?? false,
  leaderboardOptIn: p?.leaderboardOptIn ?? false,
});

/** Request body for the editable fields (all of them, or only changed ones vs `base`). */
export function toProfileBody(v: ProfileValues, base?: ProfileValues): Record<string, unknown> {
  const full: Record<string, unknown> = {
    handle: v.handle.trim().toLowerCase(),
    displayName: v.displayName.trim(),
    bio: v.bio.trim() ? v.bio.trim() : null,
    niches: splitTags(v.niches),
    languages: splitTags(v.languages),
    experienceLevel: v.experienceLevel || null,
    profilePublic: v.profilePublic,
    leaderboardOptIn: v.leaderboardOptIn,
  };
  if (!base) return full;
  const b = toProfileBody(base);
  return Object.fromEntries(
    Object.entries(full).filter(([k, val]) => JSON.stringify(val) !== JSON.stringify(b[k])),
  );
}

/** Client checks mirroring the API (the API stays the authority). */
export function validateProfile(v: ProfileValues): Record<string, string> {
  const e: Record<string, string> = {};
  const h = v.handle.trim().toLowerCase();
  if (!HANDLE_PATTERN.test(h)) e.handle = 'Use 3 to 40 lowercase letters, digits or underscores.';
  else if (RESERVED_HANDLES.includes(h)) e.handle = 'This username is reserved.';
  if (!v.displayName.trim()) e.displayName = 'Enter a display name.';
  if (v.bio.length > 500) e.bio = 'Keep the bio under 500 characters.';
  const n = tagError(v.niches, 'niches');
  if (n) e.niches = n;
  const l = tagError(v.languages, 'languages');
  if (l) e.languages = l;
  return e;
}

/** MS §12 step 2 fields. `showVisibility` adds the public profile and leaderboard switches. */
export function ProfileFields({
  value,
  onChange,
  errors,
  showVisibility,
}: {
  value: ProfileValues;
  onChange: (v: ProfileValues) => void;
  errors: Record<string, string>;
  showVisibility: boolean;
}) {
  const id = useId();
  const set = <K extends keyof ProfileValues>(k: K, v: ProfileValues[K]) =>
    onChange({ ...value, [k]: v });
  return (
    <div className="flex flex-col gap-4">
      <Field
        id={`${id}-handle`}
        label="Username"
        hint="3 to 40 lowercase letters, digits or underscores. Brands see this."
        error={errors.handle}
      >
        {(p) => (
          <Input
            {...p}
            className="h-11"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={value.handle}
            maxLength={40}
            onChange={(e) => set('handle', e.target.value.toLowerCase())}
          />
        )}
      </Field>
      <Field id={`${id}-name`} label="Display name" error={errors.displayName}>
        {(p) => (
          <Input
            {...p}
            className="h-11"
            maxLength={80}
            value={value.displayName}
            onChange={(e) => set('displayName', e.target.value)}
          />
        )}
      </Field>
      <Field
        id={`${id}-bio`}
        label="Bio (optional)"
        hint="Up to 500 characters about you and your content."
        error={errors.bio}
      >
        {(p) => (
          <Textarea
            {...p}
            rows={3}
            maxLength={500}
            value={value.bio}
            onChange={(e) => set('bio', e.target.value)}
          />
        )}
      </Field>
      <Field
        id={`${id}-niches`}
        label="Content niches (optional)"
        hint="Separate with commas, for example cricket, tech reviews, cooking."
        error={errors.niches}
      >
        {(p) => (
          <Input
            {...p}
            className="h-11"
            value={value.niches}
            onChange={(e) => set('niches', e.target.value)}
          />
        )}
      </Field>
      <Field
        id={`${id}-languages`}
        label="Languages you create in (optional)"
        hint="Separate with commas. Some campaigns ask for a specific language."
        error={errors.languages}
      >
        {(p) => (
          <Input
            {...p}
            className="h-11"
            value={value.languages}
            onChange={(e) => set('languages', e.target.value)}
          />
        )}
      </Field>
      <Field id={`${id}-level`} label="Experience level (optional)" error={errors.experienceLevel}>
        {(p) => (
          <Select
            {...p}
            className="h-11"
            value={value.experienceLevel}
            onChange={(e) =>
              set('experienceLevel', e.target.value as ProfileValues['experienceLevel'])
            }
          >
            <option value="">Prefer not to say</option>
            {EXPERIENCE_LEVELS.map((l) => (
              <option key={l} value={l}>
                {EXPERIENCE_LABEL[l]}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <p className="text-xs text-fg-muted">
        Profile photos can be added once file uploads are available.
      </p>
      {showVisibility && (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <div className="flex min-h-11 items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-fg">Public profile</p>
              <p className="text-xs text-fg-muted">
                Shows your username, display name, bio, niches and languages. Never your email.
              </p>
            </div>
            <Switch
              label="Public profile"
              checked={value.profilePublic}
              onCheckedChange={(v) => set('profilePublic', v)}
            />
          </div>
          <div className="flex min-h-11 items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-fg">Show me on the leaderboard</p>
              <p className="text-xs text-fg-muted">
                Rankings start once verified results exist. You can opt out any time.
              </p>
            </div>
            <Switch
              label="Show me on the leaderboard"
              checked={value.leaderboardOptIn}
              onCheckedChange={(v) => set('leaderboardOptIn', v)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export function useCreatorProfile(enabled = true) {
  return useQuery({
    queryKey: ['creator-profile'],
    enabled,
    queryFn: () => api<CreatorProfileDto>('/creators/me'),
  });
}

/** /creator/profile: GET/PATCH /creators/me (changed fields only). */
export function ProfileScreen() {
  const qc = useQueryClient();
  const toast = useToast();
  const profile = useCreatorProfile();
  const [value, setValue] = useState<ProfileValues>(toProfileValues(undefined));
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (profile.data) setValue(toProfileValues(profile.data));
  }, [profile.data]);
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<CreatorProfileDto>('/creators/me', { method: 'PATCH', body }),
    onSuccess: (data) => {
      qc.setQueryData(['creator-profile'], data);
      toast('Profile saved.', 'success');
    },
    onError: (e) => {
      if (e instanceof ApiError) setErrors(e.fields);
    },
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const v = validateProfile(value);
    setErrors(v);
    if (Object.keys(v).length) return;
    const body = toProfileBody(value, toProfileValues(profile.data));
    if (!Object.keys(body).length) {
      toast('No changes to save.', 'info');
      return;
    }
    save.mutate(body);
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Creator profile</h1>
        <p className="mt-1 text-sm text-fg-secondary">
          How brands see you when you join or apply to their campaigns.
        </p>
      </div>
      <Card className="flex flex-col gap-5">
        {profile.isLoading ? (
          <Skeleton className="h-96" />
        ) : profile.error ? (
          <Alert tone="danger" className="flex flex-col items-start gap-3">
            {errorText(profile.error, 'Your profile could not be loaded.')}
            <Button
              size="sm"
              variant="secondary"
              className="min-h-11"
              onClick={() => void profile.refetch()}
            >
              Try again
            </Button>
          </Alert>
        ) : (
          <form noValidate onSubmit={submit} className="flex flex-col gap-5">
            <div aria-live="polite">
              {save.error && (
                <Alert tone="danger">{errorText(save.error, 'Your profile was not saved.')}</Alert>
              )}
            </div>
            <ProfileFields value={value} onChange={setValue} errors={errors} showVisibility />
            <Button type="submit" className="h-11 self-start" loading={save.isPending}>
              Save profile
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
