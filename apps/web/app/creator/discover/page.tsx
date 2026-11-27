import { Suspense } from 'react';
import { DiscoverView } from '@/components/marketplace/discover-view';

export const metadata = { title: 'Discover' };

export default function CreatorDiscoverPage() {
  return (
    <Suspense>
      <DiscoverView variant="creator" />
    </Suspense>
  );
}
