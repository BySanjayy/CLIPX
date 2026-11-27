import { notFound } from 'next/navigation';
import { AdminCampaignReview } from '@/components/campaigns/admin';
import { UUID_RE } from '@/components/campaigns/ids';

export const metadata = { title: 'Review campaign' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  return <AdminCampaignReview id={id} />;
}
