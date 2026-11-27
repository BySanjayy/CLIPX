import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { CampaignBuilderScreen } from '@/components/campaigns/builder';
import { UUID_RE } from '@/components/campaigns/ids';

export const metadata = { title: 'Campaign builder' };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  return (
    <Suspense>
      <CampaignBuilderScreen id={id} />
    </Suspense>
  );
}
