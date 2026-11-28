'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronsLeft, ChevronsRight, LogOut, Menu, MoreHorizontal, X } from 'lucide-react';
import { Button, Logo, Skeleton, cn } from '@clipx/ui';
import { api } from '@/lib/api';
import {
  ADMIN_NAV,
  AGENCY_NAV,
  BRAND_NAV,
  CREATOR_NAV,
  CURRENT_BUILD_PHASE,
  MOBILE_TABS,
  type NavItem,
} from '@/lib/nav';
import { NotificationBell } from './engagement-screens';
import { ReferralAutoClaim } from './referral-claim';
import { useMe, usePermissions, useWorkspaces } from './use-me';

type Area = 'creator' | 'brand' | 'agency' | 'admin';
const DEFAULT_THEME: Record<Area, 'light' | 'dark'> = {
  creator: 'dark',
  brand: 'light',
  agency: 'light',
  admin: 'light',
};

/**
 * Authenticated application shell (MS §9, DS sidebar/top bar). Client-guarded:
 * pages render only for a signed-in user; the API re-checks every request.
 * Theme: area default (D-007) unless the user saved a preference on their account.
 */
const NAV = { creator: CREATOR_NAV, brand: BRAND_NAV, agency: AGENCY_NAV, admin: ADMIN_NAV };

export function AppShell({ area, children }: { area: Area; children: React.ReactNode }) {
  const me = useMe();
  const perms = usePermissions(!!me.data);
  // Items limited to some permissions stay hidden until the permissions are known.
  const allowed = (n: NavItem) =>
    !n.anyOf || n.anyOf.some((p) => perms.data?.platform.includes(p) ?? false);
  const nav = NAV[area].filter(allowed);
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  // Collapsed 72 px desktop sidebar (MS §7). Per-viewer convenience only, so browser storage is fine.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem('clipx.sidebar.collapsed') === '1');
    } catch {
      /* storage unavailable: keep expanded */
    }
  }, []);
  const toggleCollapsed = () =>
    setCollapsed((c) => {
      try {
        window.localStorage.setItem('clipx.sidebar.collapsed', c ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !c;
    });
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
    const target = workspaces.data?.find((w) => w.organizationId === organizationId);
    router.push(
      !organizationId ? '/creator' : target?.organizationType === 'agency' ? '/agency' : '/brand',
    );
  };

  const renderNav = (compact: boolean) => (
    <nav
      aria-label={`${area} navigation`}
      className={cn('flex flex-col gap-6', compact ? 'p-2' : 'p-4')}
    >
      {groups.map((g) => (
        <div key={g} className="flex flex-col gap-1">
          {g && !compact && (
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
                  aria-label={compact ? n.label : undefined}
                  title={compact ? n.label : undefined}
                  className={cn(
                    'flex min-h-11 items-center gap-3 rounded-control px-3 py-2 text-sm font-medium text-fg-secondary hover:bg-surface-muted hover:text-fg',
                    compact && 'justify-center px-0',
                    active && 'bg-surface-muted text-fg',
                  )}
                >
                  <n.icon className="size-4 shrink-0" aria-hidden />
                  {!compact && <span className="flex-1">{n.label}</span>}
                  {!compact && n.phase > CURRENT_BUILD_PHASE && (
                    <span className="text-[10px] font-semibold uppercase text-fg-muted">Soon</span>
                  )}
                </Link>
              );
            })}
        </div>
      ))}
    </nav>
  );
  const sidebar = renderNav(false);
  const tabs = MOBILE_TABS[area].filter(allowed);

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
                className="h-11 max-w-48 rounded-control border border-line-control bg-surface px-2 text-sm text-fg"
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
          {area !== 'admin' && (
            <NotificationBell href={`/${area === 'agency' ? 'brand' : area}/notifications`} />
          )}
          <span className="hidden text-sm text-fg-secondary md:inline">{me.data.displayName}</span>
          <Button variant="ghost" size="sm" onClick={() => void logout()}>
            <LogOut className="size-4" aria-hidden /> Log out
          </Button>
        </div>
      </header>
      <div className="flex">
        <aside
          className={cn(
            'sticky top-header hidden h-[calc(100dvh-4rem)] shrink-0 flex-col overflow-y-auto border-r border-line bg-surface lg:flex',
            collapsed ? 'w-sidebar-collapsed' : 'w-sidebar',
          )}
        >
          <div className="flex-1">{renderNav(collapsed)}</div>
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-pressed={collapsed}
            className="m-2 flex min-h-11 items-center justify-center gap-2 rounded-control text-sm text-fg-secondary hover:bg-surface-muted"
          >
            {collapsed ? (
              <ChevronsRight className="size-4" aria-hidden />
            ) : (
              <>
                <ChevronsLeft className="size-4" aria-hidden /> Collapse
              </>
            )}
          </button>
        </aside>
        {open && (
          <aside
            id="app-sidebar"
            className="fixed inset-x-0 top-header bottom-0 z-40 overflow-y-auto bg-surface lg:hidden"
          >
            {sidebar}
          </aside>
        )}
        <main id="main" className="min-w-0 flex-1 px-4 py-6 pb-24 sm:px-6 lg:px-8 lg:pb-6">
          <ReferralAutoClaim me={me.data} />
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
      {/* Mobile bottom tab bar (MS §7 / DS: sidebar becomes a tab bar on small screens). */}
      <nav
        aria-label={`${area} quick navigation`}
        className="fixed inset-x-0 bottom-0 z-30 grid border-t border-line bg-surface lg:hidden"
        style={{ gridTemplateColumns: `repeat(${tabs.length + 1}, minmax(0, 1fr))` }}
      >
        {tabs.map((t) => {
          const active = pathname === t.href;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-fg-secondary',
                active && 'text-primary-ink',
              )}
            >
              <t.icon className="size-5" aria-hidden />
              {t.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-controls="app-sidebar"
          aria-expanded={open}
          className="flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-fg-secondary"
        >
          <MoreHorizontal className="size-5" aria-hidden />
          More
        </button>
      </nav>
    </div>
  );
}
