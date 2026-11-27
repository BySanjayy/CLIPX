import { Suspense } from 'react';
import { AdminCampaignQueue } from '@/components/campaigns/admin';

export const metadata = { title: 'Campaign review' };

export default function Page() {
  return (
    <Suspense>
      <AdminCampaignQueue />
    </Suspense>
  );
}
