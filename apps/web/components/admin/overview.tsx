'use client';

import Link from 'next/link';
import type { PlatformPermission } from '@clipx/contracts';
import { Alert, Skeleton } from '@clipx/ui';
import { PageHeader, useActiveOrg } from '../brand/common';

type Can = (p: string) => boolean;

/** P-1 (D-036): reading the support queue and working tickets are separate permissions. */
export const SUPPORT_READ = 'admin:support:read';
export const SUPPORT_WORK: PlatformPermission = 'admin:support:tickets';

/** A queue is listed when the staff member holds any of its permissions (D-035). */
const QUEUES: {
  href: string;
  title: string;
  text: (can: Can) => string;
  anyOf: string[];
}[] = [
  {
    href: '/admin/campaigns',
    title: 'Campaign review',
    text: (can) =>
      can('admin:campaigns:review')
        ? 'Approve or reject campaigns submitted by brands.'
        : 'Suspend campaigns that break the rules, and check suspended ones.',
    anyOf: ['admin:campaigns:review', 'admin:campaigns:suspend'],
  },
  {
    href: '/admin/support',
    title: 'Support',
    text: (can) =>
      can(SUPPORT_WORK)
        ? 'Answer, escalate and resolve support requests.'
        : 'Read support requests and their history (read only).',
    anyOf: [SUPPORT_READ, SUPPORT_WORK],
  },
  {
    href: '/admin/featured',
    title: 'Featured placements',
    text: () => 'Choose which active campaigns appear as Featured in Discover.',
    anyOf: ['admin:featured:manage'],
  },
  {
    href: '/admin/categories',
    title: 'Campaign categories',
    text: () => 'Add, rename or deactivate campaign categories.',
    anyOf: ['admin:categories:manage'],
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
  const available = QUEUES.filter((q) => q.anyOf.some((p) => org.hasPlatform(p)));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Admin console"
        description="Work queues for the CLIPX team. Decisions and setting changes ask for a reason, which is kept in the audit log; sensitive ones also ask you to confirm your password."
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
                <span className="text-sm text-fg-secondary">{q.text(org.hasPlatform)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
