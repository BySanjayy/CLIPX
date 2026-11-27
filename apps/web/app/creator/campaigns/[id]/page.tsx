import { CampaignDetail } from '@/components/marketplace/campaign-detail';

export const metadata = { title: 'Campaign' };

/** Campaign detail inside the creator app: membership, rules version and leave action. */
export default async function CreatorCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CampaignDetail id={id} variant="creator" />;
}
