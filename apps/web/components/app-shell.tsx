'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut, Menu, X } from 'lucide-react';
import { Button, Logo, Skeleton, cn } from '@clipx/ui';
import { api } from '@/lib/api';
import { ADMIN_NAV, BRAND_NAV, CREATOR_NAV } from '@/lib/nav';
import { useMe, useWorkspaces } from './use-me';

type Area = 'creator' | 'brand' | 'admin';
const DEFAULT_THEME: Record<Area, 'light' | 'dark'> = {
  creator: 'dark',
  brand: 'light',
  admin: 'light',
};

/**
 * Authenticated application shell (MS §9, DS sidebar/top bar). Client-guarded:
 * pages render only for a signed-in user; the API re-checks every request.
 * Theme: area default (D-007) unless the user saved a preference on their account.
 */
const NAV = { creator: CREATOR_NAV, brand: BRAND_NAV, admin: ADMIN_NAV };

export function AppShell({ area, children }: { area: Area; children: React.ReactNode }) {
  const nav = NAV[area];
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const workspaces = useWorkspaces(!!me.data);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (me.data === null) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [me.data, pathname, router]);

  const pref = me.data?.themePreference;
  const theme = pref && pref !== 'system' ? pref : DEFAULT_THEME[area];

  if (!me.data) {
    return (
      <div
        data-theme={DEFAULT_THEME[area]}
        className="flex min-h-dvh items-center justify-center"
        aria-busy="true"
      >
        <span className="sr-only">Loading your workspace</span>
        <Skeleton className="h-8 w-48" />
      </div>
    );
  }

  const groups = [...new Set(nav.map((n) => n.group ?? ''))];
  const logout = async () => {
    await api('/auth/logout', { method: 'POST', noRefresh: true }).catch(() => undefined);
    qc.clear();
    router.replace('/login');
  };
  const switchTo = async (organizationId: string | null) => {
    await api('/me/workspaces/switch', { method: 'POST', body: { organizationId } });
    await qc.invalidateQueries();
    router.push(organizationId ? '/brand' : '/creator');
  };

  const sidebar = (
    <nav aria-label={`${area} navigation`} className="flex flex-col gap-6 p-4">
      {groups.map((g) => (
        <div key={g} className="flex flex-col gap-1">
          {g && (
            <p className="px-3 text-xs font-semibold uppercase tracking-wide text-fg-muted">{g}</p>
          )}
          {nav
            .filter((n) => (n.group ?? '') === g)
            .map((n) => {
              const active = pathname === n.href;
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center gap-3 rounded-control px-3 py-2 text-sm font-medium text-fg-secondary hover:bg-surface-muted hover:text-fg',
                    active && 'bg-surface-muted text-fg',
                  )}
                >
                  <n.icon className="size-4 shrink-0" aria-hidden />
                  <span className="flex-1">{n.label}</span>
                  {n.phase > 1 && (
                    <span className="text-[10px] font-semibold uppercase text-fg-muted">Soon</span>
                  )}
                </Link>
              );
            })}
        </div>
      ))}
    </nav>
  );

  return (
    <div data-theme={theme} className="min-h-dvh">
      <header className="sticky top-0 z-30 flex h-header items-center justify-between gap-3 border-b border-line bg-surface px-4">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label={open ? 'Close navigation' : 'Open navigation'}
            aria-expanded={open}
            aria-controls="app-sidebar"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </Button>
          <Link href={`/${area}`} aria-label="CLIPX workspace home">
            <Logo />
          </Link>
        </div>
        <div className="flex items-center gap-2">
          {workspaces.data && workspaces.data.length > 1 && (
            <label className="hidden items-center gap-2 text-sm text-fg-secondary sm:flex">
              <span className="sr-only">Switch workspace</span>
              <select
                className="h-9 max-w-48 rounded-control border border-line-control bg-surface px-2 text-sm text-fg"
                value={me.data.activeOrganizationId ?? ''}
                onChange={(e) => void switchTo(e.target.value || null)}
              >
                {workspaces.data.map((w) => (
                  <option key={w.organizationId ?? 'creator'} value={w.organizationId ?? ''}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span className="hidden text-sm text-fg-secondary md:inline">{me.data.displayName}</span>
          <Button variant="ghost" size="sm" onClick={() => void logout()}>
            <LogOut className="size-4" aria-hidden /> Log out
          </Button>
        </div>
      </header>
      <div className="flex">
        <aside className="sticky top-header hidden h-[calc(100dvh-4rem)] w-sidebar shrink-0 overflow-y-auto border-r border-line bg-surface lg:block">
          {sidebar}
        </aside>
        {open && (
          <aside
            id="app-sidebar"
            className="fixed inset-x-0 top-header bottom-0 z-20 overflow-y-auto bg-surface lg:hidden"
          >
            {sidebar}
          </aside>
        )}
        <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {!me.data.emailVerified && (
            <div
              role="status"
              className="mb-6 rounded-control border-l-4 border-warning bg-surface-muted px-4 py-3 text-sm text-fg"
            >
              Verify your email to unlock all features. Check your inbox for the link.
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
