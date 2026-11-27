'use client';

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { passwordChangeSchema } from '@clipx/contracts';
import { Alert, Button, Card, Field, Input } from '@clipx/ui';
import { api, ApiError } from '@/lib/api';

/** POST /auth/password/change (MS §31). Other devices are signed out by the API. */
export function PasswordChangeCard() {
  const qc = useQueryClient();
  const [result, setResult] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const form = useForm<z.input<typeof passwordChangeSchema>>({
    resolver: zodResolver(passwordChangeSchema),
  });

  const onSubmit = form.handleSubmit(async (values) => {
    setResult(null);
    try {
      await api('/auth/password/change', { method: 'POST', body: values });
      form.reset();
      setResult({ tone: 'success', text: 'Password changed. Your other devices were signed out.' });
      void qc.invalidateQueries({ queryKey: ['sessions'] });
    } catch (e) {
      if (e instanceof ApiError) {
        for (const [k, msg] of Object.entries(e.fields))
          form.setError(k as keyof typeof values, { message: msg });
        setResult({ tone: 'danger', text: e.message });
      } else setResult({ tone: 'danger', text: 'Could not change your password. Try again.' });
    }
  });

  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-fg">Change password</h2>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {result && <Alert tone={result.tone}>{result.text}</Alert>}
        <Field
          id="currentPassword"
          label="Current password"
          error={form.formState.errors.currentPassword?.message}
        >
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="current-password"
              {...form.register('currentPassword')}
            />
          )}
        </Field>
        <Field
          id="newPassword"
          label="New password"
          hint="At least 10 characters."
          error={form.formState.errors.newPassword?.message}
        >
          {(p) => (
            <Input
              {...p}
              type="password"
              autoComplete="new-password"
              {...form.register('newPassword')}
            />
          )}
        </Field>
        <Button type="submit" className="self-start" loading={form.formState.isSubmitting}>
          Change password
        </Button>
      </form>
    </Card>
  );
}
