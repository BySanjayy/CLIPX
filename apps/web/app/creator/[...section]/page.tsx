import { notFound } from 'next/navigation';
import { ComingSoon } from '@/components/coming-soon';
import { CREATOR_NAV, findNav } from '@/lib/nav';

/** Shell placeholders for MS §9 routes built in later phases. Unknown paths 404. */
export default async function Page({ params }: { params: Promise<{ section: string[] }> }) {
  const { section } = await params;
  const item = findNav(CREATOR_NAV, '/creator/' + section.join('/'));
  if (!item) notFound();
  return <ComingSoon title={item.label} phase={item.phase} />;
}
