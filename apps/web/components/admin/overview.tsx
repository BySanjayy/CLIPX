'use client';

import Link from 'next/link';
import type { PlatformPermission } from '@clipx/contracts';
import { Alert, Skeleton } from '@clipx/ui';
import { PageHeader, useActiveOrg } from '../brand/common';

const QUEUES: { href: string; title: string; text: string; permission: PlatformPermission }[] = [
  {
    href: '/admin/campaigns',
    title: 'Campaign review',
    text: 'Approve or reject campaigns submitted by brands.',
    permission: 'admin:campaigns:review',
  },
  {
    href: '/admin/support',
    title: 'Support',
    text: 'Answer, escalate and resolve support requests.',
    permission: 'admin:support:tickets',
  },
  {
    href: '/admin/featured',
    title: 'Featured placements',
    text: 'Choose which active campaigns appear as Featured in Discover.',
    permission: 'admin:featured:manage',
  },
  {
    href: '/admin/categories',
    title: 'Campaign categories',
    text: 'Add, rename or deactivate campaign categories.',
    permission: 'admin:categories:manage',
  },
];

/** Admin console home: links to the queues the signed-in staff member can use. */
export function AdminOverview() {
  const org = useActiveOrg();
  if (org.loading) return <Skeleton className="h-48" />;
  if (!org.canPlatform('admin:access'))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Admin console" />
        <Alert tone="danger">You are not authorised to use the admin console.</Alert>
      </div>
    );
  const available = QUEUES.filter((q) => org.canPlatform(q.permission));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Admin console"
        description="Work queues for the CLIPX team. Sensitive changes ask you to confirm your password first."
      />
      {available.length === 0 ? (
        <Alert tone="info">
          Your admin role has no Phase 2 work queues. Other admin areas open in later releases.
        </Alert>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {available.map((q) => (
            <li key={q.href}>
              <Link
                href={q.href}
                className="flex h-full min-h-11 flex-col gap-1 rounded-card border border-line bg-surface p-5 hover:bg-surface-muted"
              >
                <span className="text-lg font-semibold text-fg">{q.title}</span>
                <span className="text-sm text-fg-secondary">{q.text}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
