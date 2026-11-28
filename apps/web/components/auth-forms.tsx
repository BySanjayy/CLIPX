'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useForm, type FieldValues, type Path, type UseFormSetError } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  emailSchema,
  loginRequestSchema,
  passwordSchema,
  registerRequestSchema,
  type MeResponse,
} from '@clipx/contracts';
import { Alert, Button, Field, Input } from '@clipx/ui';
import { api, ApiError } from '@/lib/api';
import { safeNext } from '@/lib/safe-next';
import { ReferralSignupNote } from './referral-claim';

function useServerErrors<T extends FieldValues>(setError: UseFormSetError<T>) {
  const [formError, setFormError] = useState<string | null>(null);
  const handle = (e: unknown) => {
    if (e instanceof ApiError) {
      for (const [k, msg] of Object.entries(e.fields)) setError(k as Path<T>, { message: msg });
      setFormError(e.message);
    } else setFormError('Something went wrong. Please try again.');
  };
  return { formError, setFormError, handle };
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const form = useForm<z.input<typeof loginRequestSchema>>({
    resolver: zodResolver(loginRequestSchema),
  });
  const { formError, setFormError, handle } = useServerErrors(form.setError);

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api('/auth/login', { method: 'POST', body: values, noRefresh: true });
      const me = await api<MeResponse>('/me');
      qc.setQueryData(['me'], me);
      router.replace(
        safeNext(params.get('next'), window.location.origin) ??
          (me.activeOrganizationId ? '/brand' : '/creator'),
      );
    } catch (e) {
      handle(e);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-fg">Log in</h1>
      {formError && <Alert tone="danger">{formError}</Alert>}
      <Field id="email" label="Email" error={form.formState.errors.email?.message}>
        {(p) => <Input {...p} type="email" autoComplete="email" {...form.register('email')} />}
      </Field>
      <Field id="password" label="Password" error={form.formState.errors.password?.message}>
        {(p) => (
          <Input
            {...p}
            type="password"
            autoComplete="current-password"
            {...form.register('password')}
          />
        )}
      </Field>
      <Button type="submit" loading={form.formState.isSubmitting}>
        Log in
      </Button>
      <div className="flex justify-between text-sm">
        <Link href="/forgot-password" className="text-primary-ink hover:underline">
          Forgot password?
        </Link>
        <Link href="/register" className="text-primary-ink hover:underline">
          Create account
        </Link>
      </div>
    </form>
  );
}

const registerFormSchema = registerRequestSchema.extend({
  acceptTerms: z.boolean().refine((v) => v, 'You must accept the terms to continue'),
});

export function RegisterForm({ intent }: { intent: 'creator' | 'brand' | 'agency' }) {
  const [done, setDone] = useState(false);
  const form = useForm<z.input<typeof registerFormSchema>>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: { intent, acceptTerms: false },
  });
  const { formError, setFormError, handle } = useServerErrors(form.setError);
  const isOrg = intent !== 'creator';

  const onSubmit = form.handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api('/auth/register', { method: 'POST', body: { ...values, intent }, noRefresh: true });
      setDone(true);
    } catch (e) {
      handle(e);
    }
  });

  if (done) {
    return (
      <div className="flex flex-col gap-4" role="status">
        <h1 className="text-2xl font-bold text-fg">Check your email</h1>
        <p className="text-sm text-fg-secondary">
          If this email can be used, we have sent a verification link. Open it to finish setting up
          your account, then log in.
        </p>
        <Suspense fallback={null}>
          <ReferralSignupNote />
        </Suspense>
        <Button asChild variant="secondary">
          <Link href="/login">Go to log in</Link>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-fg">
        {intent === 'creator'
          ? 'Create your creator account'
          : intent === 'brand'
            ? 'Create your brand account'
            : 'Create your agency account'}
      </h1>
      {formError && <Alert tone="danger">{formError}</Alert>}
      <Suspense fallback={null}>
        <ReferralSignupNote />
      </Suspense>
      <Field id="displayName" label="Your name" error={form.formState.errors.displayName?.message}>
        {(p) => <Input {...p} autoComplete="name" {...form.register('displayName')} />}
      </Field>
      {isOrg && (
        <Field
          id="organizationName"
          label={intent === 'brand' ? 'Brand or company name' : 'Agency name'}
          error={form.formState.errors.organizationName?.message}
        >
          {(p) => (
            <Input
              {...p}
              autoComplete="organization"
              {...form.register('organizationName', { required: 'Required' })}
            />
          )}
        </Field>
      )}
      <Field id="email" label="Email" error={form.formState.errors.email?.message}>
        {(p) => <Input {...p} type="email" autoComplete="email" {...form.register('email')} />}
      </Field>
      <Field
        id="password"
        label="Password"
        hint="At least 10 characters."
        error={form.formState.errors.password?.message}
      >
        {(p) => (
          <Input
            {...p}
            type="password"
            autoComplete="new-password"
            {...form.register('password')}
          />
        )}
      </Field>
      <div className="flex flex-col gap-1">
        <label className="flex items-start gap-2 text-sm text-fg-secondary">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-primary"
            {...form.register('acceptTerms')}
            aria-describedby={form.formState.errors.acceptTerms ? 'terms-error' : undefined}
          />
          <span>
            I agree to the{' '}
            <Link href="/legal/terms" className="text-primary-ink underline">
              terms
            </Link>{' '}
            and{' '}
            <Link href="/legal/privacy" className="text-primary-ink underline">
              privacy policy
            </Link>
            .
          </span>
        </label>
        {form.formState.errors.acceptTerms && (
          <p id="terms-error" role="alert" className="text-xs font-medium text-danger">
            {form.formState.errors.acceptTerms.message}
          </p>
        )}
      </div>
      <Button type="submit" loading={form.formState.isSubmitting}>
        Create account
      </Button>
      <p className="text-sm text-fg-secondary">
        Already have an account?{' '}
        <Link href="/login" className="text-primary-ink underline">
          Log in
        </Link>
      </p>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [done, setDone] = useState(false);
  const form = useForm<{ email: string }>({
    resolver: zodResolver(z.object({ email: emailSchema })),
  });
  const { formError, handle } = useServerErrors(form.setError);
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await api('/auth/password/forgot', { method: 'POST', body: values, noRefresh: true });
      setDone(true);
    } catch (e) {
      handle(e);
    }
  });
  if (done)
    return (
      <Alert tone="success">
        If an account exists for this email, we have sent a reset link. It expires in one hour.
      </Alert>
    );
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-fg">Reset your password</h1>
      {formError && <Alert tone="danger">{formError}</Alert>}
      <Field id="email" label="Email" error={form.formState.errors.email?.message}>
        {(p) => <Input {...p} type="email" autoComplete="email" {...form.register('email')} />}
      </Field>
      <Button type="submit" loading={form.formState.isSubmitting}>
        Send reset link
      </Button>
    </form>
  );
}

export function ResetPasswordForm() {
  const token = useSearchParams().get('token') ?? '';
  const [done, setDone] = useState(false);
  const form = useForm<{ password: string }>({
    resolver: zodResolver(z.object({ password: passwordSchema })),
  });
  const { formError, handle } = useServerErrors(form.setError);
  const onSubmit = form.handleSubmit(async ({ password }) => {
    try {
      await api('/auth/password/reset', {
        method: 'POST',
        body: { token, password },
        noRefresh: true,
      });
      setDone(true);
    } catch (e) {
      handle(e);
    }
  });
  if (done)
    return (
      <div className="flex flex-col gap-4">
        <Alert tone="success">Your password was reset. All devices were signed out.</Alert>
        <Button asChild>
          <Link href="/login">Log in</Link>
        </Button>
      </div>
    );
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-fg">Choose a new password</h1>
      {!token && (
        <Alert tone="danger">This reset link is missing its token. Request a new link.</Alert>
      )}
      {formError && <Alert tone="danger">{formError}</Alert>}
      <Field
        id="password"
        label="New password"
        hint="At least 10 characters."
        error={form.formState.errors.password?.message}
      >
        {(p) => (
          <Input
            {...p}
            type="password"
            autoComplete="new-password"
            {...form.register('password')}
          />
        )}
      </Field>
      <Button type="submit" disabled={!token} loading={form.formState.isSubmitting}>
        Reset password
      </Button>
    </form>
  );
}

/** Confirms a one-time token from an email link (verify email or accept invitation). */
export function TokenAction({
  path,
  success,
  failure,
  token: given,
}: {
  path: (t: string) => string;
  success: string;
  failure: string;
  token?: string;
}) {
  const params = useSearchParams();
  const token = given ?? params.get('token') ?? '';
  const here = usePathname();
  const [state, setState] = useState<'working' | 'ok' | 'error' | 'login'>('working');
  const [message, setMessage] = useState(failure);
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    if (!token) return setState('error');
    api(path(token), { method: 'POST', body: { token } })
      .then(() => setState('ok'))
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.code === 'AUTH_REQUIRED') return setState('login');
        if (e instanceof ApiError) setMessage(e.message);
        setState('error');
      });
  }, [path, token]);
  return (
    <div className="flex flex-col gap-4" aria-live="polite">
      {state === 'working' && <p className="text-sm text-fg-secondary">Checking your link…</p>}
      {state === 'ok' && <Alert tone="success">{success}</Alert>}
      {state === 'error' && <Alert tone="danger">{message}</Alert>}
      {state === 'login' && (
        <Alert tone="info">Log in with the invited email address to accept this invitation.</Alert>
      )}
      {state !== 'working' && (
        <Button asChild variant={state === 'login' ? 'primary' : 'secondary'}>
          {/* After login, return here so the token is confirmed automatically. */}
          <Link href={state === 'login' ? `/login?next=${encodeURIComponent(here)}` : '/login'}>
            {state === 'login' ? 'Log in to continue' : 'Go to log in'}
          </Link>
        </Button>
      )}
    </div>
  );
}
