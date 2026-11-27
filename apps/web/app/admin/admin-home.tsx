'use client';

import { Alert } from '@clipx/ui';
import { ComingSoon } from '@/components/coming-soon';
import { usePermissions } from '@/components/use-me';

/** UI check is cosmetic; every admin API enforces admin permissions server-side (MS §11). */
export function AdminHome() {
  const perms = usePermissions(true);
  if (perms.isLoading) return null;
  if (!perms.data?.platform.includes('admin:access'))
    return <Alert tone="danger">You do not have access to the admin console.</Alert>;
  return <ComingSoon title="Admin console" phase={4} />;
}
