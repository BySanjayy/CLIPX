'use client';

import { AdminOverview } from '@/components/admin/overview';

/** UI check is cosmetic; every admin API enforces admin permissions server-side (MS §11). */
export function AdminHome() {
  return <AdminOverview />;
}
