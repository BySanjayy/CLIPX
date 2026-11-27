import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { CampaignDetailScreen } from '@/components/campaigns/detail';
import { UUID_RE } from '@/components/campaigns/ids';

export const metadata = { title: 'Campaign' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  return (
    <Suspense>
      <CampaignDetailScreen id={id} />
    </Suspense>
  );
}
