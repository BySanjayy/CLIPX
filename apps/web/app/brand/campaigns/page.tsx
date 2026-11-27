import { Suspense } from 'react';
import { CampaignListScreen } from '@/components/campaigns/campaign-list';

export const metadata = { title: 'Campaigns' };

export default function Page() {
  return (
    <Suspense>
      <CampaignListScreen />
    </Suspense>
  );
}
