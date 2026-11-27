import type { Metadata } from 'next';
import { CampaignDetail } from '@/components/marketplace/campaign-detail';

export const metadata: Metadata = { title: 'Campaign' };

/** Public campaign detail (MS §10.4). Private or unpublished campaigns render a 404 message. */
export default async function CampaignPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <CampaignDetail slug={slug} variant="public" />;
}
