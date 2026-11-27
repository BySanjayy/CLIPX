'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, Field, Input } from '@clipx/ui';
import { api, ApiError } from '@/lib/api';
import { TAP, errText } from '../brand/common';

/** Thrown when the user closes the password dialog instead of confirming. Callers ignore it. */
export class ReauthCancelled extends Error {
  readonly cancelled = true;
  constructor() {
    super('Password confirmation cancelled.');
  }
}

/**
 * Sensitive admin actions need recent authentication (D-019): the API answers
 * 403 REAUTHENTICATION_REQUIRED until the password is re-entered on this session.
 * `withRecentAuth(fn)` runs fn; on that error it asks for the password
 * (POST /auth/reauthenticate) and retries fn once.
 */
export function useRecentAuth() {
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const [open, setOpen] = useState(false);

  const finish = useCallback((ok: boolean) => {
    setOpen(false);
    const r = resolver.current;
    resolver.current = null;
    r?.(ok);
  }, []);

  const withRecentAuth = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof ApiError && e.code === 'REAUTHENTICATION_REQUIRED')) throw e;
      const ok = await new Promise<boolean>((resolve) => {
        resolver.current = resolve;
        setOpen(true);
      });
      if (!ok) throw new ReauthCancelled();
      return fn();
    }
  }, []);

  return { withRecentAuth, dialog: <ReauthDialog open={open} onDone={finish} /> };
}

function ReauthDialog({ open, onDone }: { open: boolean; onDone: (ok: boolean) => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setPassword('');
    setError(undefined);
    // Runs after the dialog's showModal(): put focus on the password field.
    inputRef.current?.focus();
  }, [open]);

  const submit = async () => {
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      // noRefresh: a wrong password is a 401 and must not trigger a session refresh + retry.
      await api('/auth/reauthenticate', {
        method: 'POST',
        body: { password },
        noRefresh: true,
      });
      setPassword('');
      onDone(true);
    } catch (e) {
      setError(errText(e, 'Could not confirm your password.'));
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => onDone(false)}
      title="Confirm your password"
      description="This change needs a recent password check. After you confirm, similar changes work without asking again for a few minutes."
    >
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field id="reauth-password" label="Password" error={error}>
          {(p) => (
            <Input
              {...p}
              ref={inputRef}
              className="h-11"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          )}
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" className={TAP} onClick={() => onDone(false)}>
            Cancel
          </Button>
          <Button type="submit" className={TAP} loading={busy}>
            Confirm password
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function NotAuthorised({ what }: { what: string }) {
  return (
    <Alert tone="danger">
      <p>You are not authorised to {what}.</p>
      <p className="mt-1">
        <Link href="/admin" className="font-semibold text-primary-ink underline">
          Back to the admin overview
        </Link>
      </p>
    </Alert>
  );
}

export const ignoreCancel = (e: unknown): boolean => e instanceof ReauthCancelled;
