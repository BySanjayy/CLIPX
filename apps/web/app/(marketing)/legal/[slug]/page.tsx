import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageHero, PendingContent } from '@/components/marketing/sections';

/** MS §9 legal routes. Text requires qualified legal review (COMPLIANCE_CHECKLIST); none is invented here. */
const LEGAL: Record<string, string> = {
  terms: 'Terms of service',
  privacy: 'Privacy policy',
  copyright: 'Copyright policy',
  'refund-policy': 'Refund policy',
  'creator-agreement': 'Creator agreement',
  'brand-agreement': 'Brand agreement',
  'campaign-policy': 'Campaign policy',
  'community-guidelines': 'Community guidelines',
};

export function generateStaticParams() {
  return Object.keys(LEGAL).map((slug) => ({ slug }));
}
export const dynamicParams = false;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  return { title: LEGAL[(await params).slug] ?? 'Legal' };
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const title = LEGAL[(await params).slug];
  if (!title) notFound();
  return (
    <>
      <PageHero title={title} lead="This document is being prepared with legal advisers." />
      <PendingContent
        title="Not yet published"
        reason="The approved text will be published here before CLIPX opens to the public. It must be reviewed by qualified legal professionals first."
      />
    </>
  );
}
