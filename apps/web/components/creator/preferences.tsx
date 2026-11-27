'use client';

import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CONTENT_TYPES, ENABLED_PLATFORMS, type CreatorPreferencesDto } from '@clipx/contracts';
import { Alert, Button, Card, Field, Input, Skeleton, useToast } from '@clipx/ui';
import { api, ApiError } from '@/lib/api';
import { CONTENT_TYPE_LABEL, PLATFORM_LABEL } from '@/components/marketplace/format';
import { errorText, useCategories } from '@/components/marketplace/hooks';
import { CheckboxGroup, joinTags, splitTags, tagError } from './fields';
import { PlatformConnections } from './platform-connections';

export interface PreferenceValues {
  contentTypes: string[];
  platforms: string[];
  categories: string[];
  languages: string;
}

export const toPreferenceValues = (p: CreatorPreferencesDto | undefined): PreferenceValues => ({
  contentTypes: p?.contentTypes ?? [],
  platforms: p?.platforms ?? [],
  categories: p?.categories ?? [],
  languages: joinTags(p?.languages ?? []),
});

export const toPreferenceBody = (v: PreferenceValues) => ({
  contentTypes: v.contentTypes,
  platforms: v.platforms,
  categories: v.categories,
  languages: splitTags(v.languages),
});

/** MS §12 step 4 fields, shared by onboarding and settings. */
export function PreferenceFields({
  value,
  onChange,
  errors,
}: {
  value: PreferenceValues;
  onChange: (v: PreferenceValues) => void;
  errors: Record<string, string>;
}) {
  const id = useId();
  const categories = useCategories();
  return (
    <div className="flex flex-col gap-6">
      {categories.isLoading ? (
        <Skeleton className="h-32" />
      ) : categories.error ? (
        <Alert tone="danger">Categories could not be loaded.</Alert>
      ) : (
        <CheckboxGroup
          id={`${id}-categories`}
          legend="Campaign categories"
          options={(categories.data ?? []).map((c) => ({ value: c.slug, label: c.name }))}
          value={value.categories}
          onChange={(categories) => onChange({ ...value, categories })}
          error={errors.categories}
        />
      )}
      <CheckboxGroup
        id={`${id}-platforms`}
        legend="Platforms you post on"
        hint="YouTube and Instagram are available at launch."
        options={ENABLED_PLATFORMS.map((p) => ({ value: p, label: PLATFORM_LABEL[p] }))}
        value={value.platforms}
        onChange={(platforms) => onChange({ ...value, platforms })}
        error={errors.platforms}
      />
      <CheckboxGroup
        id={`${id}-types`}
        legend="Content you like to make"
        options={CONTENT_TYPES.map((t) => ({ value: t, label: CONTENT_TYPE_LABEL[t] }))}
        value={value.contentTypes}
        onChange={(contentTypes) => onChange({ ...value, contentTypes })}
        error={errors.contentTypes}
      />
      <Field
        id={`${id}-languages`}
        label="Content languages"
        hint="Separate with commas, for example Hindi, English, Tamil."
        error={errors.languages}
      >
        {(p) => (
          <Input
            {...p}
            className="h-11"
            value={value.languages}
            onChange={(e) => onChange({ ...value, languages: e.target.value })}
          />
        )}
      </Field>
    </div>
  );
}

/** /creator/settings/preferences: preferences (PATCH /creators/me/preferences) + connections. */
export function PreferencesScreen() {
  const qc = useQueryClient();
  const toast = useToast();
  const prefs = useQuery({
    queryKey: ['creator-preferences'],
    queryFn: () => api<CreatorPreferencesDto>('/creators/me/preferences'),
  });
  const [value, setValue] = useState<PreferenceValues>(toPreferenceValues(undefined));
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (prefs.data) setValue(toPreferenceValues(prefs.data));
  }, [prefs.data]);
  const save = useMutation({
    mutationFn: () =>
      api<CreatorPreferencesDto>('/creators/me/preferences', {
        method: 'PATCH',
        body: toPreferenceBody(value),
      }),
    onSuccess: (data) => {
      qc.setQueryData(['creator-preferences'], data);
      void qc.invalidateQueries({ queryKey: ['creator-dashboard'] });
      toast('Preferences saved.', 'success');
    },
    onError: (e) => {
      if (e instanceof ApiError) setErrors(e.fields);
    },
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const langErr = tagError(value.languages, 'languages');
    setErrors(langErr ? { languages: langErr } : {});
    if (!langErr) save.mutate();
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Preferences</h1>
        <p className="mt-1 text-sm text-fg-secondary">
          We use these to recommend campaigns. Nothing here is shown publicly.{' '}
          <Link
            href="/creator/settings"
            className="font-medium text-primary-ink underline underline-offset-4"
          >
            Back to settings
          </Link>
        </p>
      </div>
      <Card className="flex flex-col gap-5">
        <h2 className="text-lg font-semibold text-fg">Campaign preferences</h2>
        {prefs.isLoading ? (
          <Skeleton className="h-64" />
        ) : prefs.error ? (
          <Alert tone="danger" className="flex flex-col items-start gap-3">
            {errorText(prefs.error, 'Your preferences could not be loaded.')}
            <Button
              size="sm"
              variant="secondary"
              className="min-h-11"
              onClick={() => void prefs.refetch()}
            >
              Try again
            </Button>
          </Alert>
        ) : (
          <form noValidate onSubmit={submit} className="flex flex-col gap-6">
            <div aria-live="polite">
              {save.error && (
                <Alert tone="danger">{errorText(save.error, 'Preferences were not saved.')}</Alert>
              )}
            </div>
            <PreferenceFields value={value} onChange={setValue} errors={errors} />
            <Button type="submit" className="h-11 self-start" loading={save.isPending}>
              Save preferences
            </Button>
          </form>
        )}
      </Card>
      <Card id="platform-connections" className="flex scroll-mt-24 flex-col gap-4">
        <h2 className="text-lg font-semibold text-fg">Platform connections</h2>
        <PlatformConnections />
      </Card>
    </div>
  );
}
