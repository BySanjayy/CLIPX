import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Card } from '@clipx/ui';
import { AccountSettings } from '@/components/account-settings';

export const metadata = { title: 'Settings' };

const CREATOR_LINKS = [
  {
    href: '/creator/profile',
    title: 'Creator profile',
    body: 'Username, display name, bio, niches, languages and profile visibility.',
  },
  {
    href: '/creator/settings/preferences',
    title: 'Campaign preferences',
    body: 'Categories, platforms, content types and languages used for recommendations.',
  },
  {
    href: '/creator/settings/preferences#platform-connections',
    title: 'Platform connections',
    body: 'YouTube and Instagram connections launch with social integrations.',
  },
];

export default function SettingsPage() {
  return (
    <div className="flex flex-col gap-6">
      <AccountSettings />
      <Card className="flex max-w-3xl flex-col gap-3">
        <h2 className="text-lg font-semibold text-fg">Creator settings</h2>
        <ul className="flex flex-col divide-y divide-line">
          {CREATOR_LINKS.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                className="flex min-h-11 items-center justify-between gap-3 rounded-control py-3 hover:bg-surface-muted"
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-fg">{l.title}</span>
                  <span className="block text-xs text-fg-muted">{l.body}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-fg-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
