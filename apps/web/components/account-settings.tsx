'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import type { SessionInfo } from '@clipx/contracts';
import { Alert, Badge, Button, Card } from '@clipx/ui';
import { formatIst } from '@clipx/utilities/time-format';
import { api } from '@/lib/api';
import { PasswordChangeCard } from './password-change';
import { useMe } from './use-me';

/** Phase 1 account settings: theme (saved to the account, D-007) and device sessions (MS §11). */
export function AccountSettings() {
  const me = useMe();
  const qc = useQueryClient();
  const router = useRouter();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: () => api<SessionInfo[]>('/auth/sessions'),
  });
  const setTheme = useMutation({
    mutationFn: (themePreference: 'system' | 'light' | 'dark') =>
      api('/me', { method: 'PATCH', body: { themePreference } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['me'] }),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/auth/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }),
  });
  const logoutAll = async () => {
    await api('/auth/logout-all', { method: 'POST', noRefresh: true }).catch(() => undefined);
    qc.clear();
    router.replace('/login');
  };

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Settings</h1>
      <Card className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold text-fg">Appearance</h2>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">Theme</legend>
          {(['system', 'light', 'dark'] as const).map((t) => (
            <Button
              key={t}
              variant={me.data?.themePreference === t ? 'primary' : 'secondary'}
              size="sm"
              aria-pressed={me.data?.themePreference === t}
              onClick={() => setTheme.mutate(t)}
            >
              {t === 'system' ? 'Workspace default' : t[0]!.toUpperCase() + t.slice(1)}
            </Button>
          ))}
        </fieldset>
      </Card>
      <PasswordChangeCard />
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-fg">Signed-in devices</h2>
          <Button variant="destructive" size="sm" onClick={() => void logoutAll()}>
            Sign out everywhere
          </Button>
        </div>
        {sessions.error && <Alert tone="danger">Could not load sessions.</Alert>}
        <ul className="flex flex-col divide-y divide-line">
          {sessions.data?.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-fg">
                  {s.userAgent ?? 'Unknown device'}
                </p>
                <p className="text-xs text-fg-muted">
                  Last active {formatIst(new Date(s.lastUsedAt))} IST
                </p>
              </div>
              {s.current ? (
                <Badge tone="success">This device</Badge>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={revoke.isPending && revoke.variables === s.id}
                  onClick={() => revoke.mutate(s.id)}
                >
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <p className="text-xs text-fg-muted">
        Two-factor authentication, phone verification and Google sign-in are not available yet.
      </p>
    </div>
  );
}
