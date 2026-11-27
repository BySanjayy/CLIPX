import type { Metadata } from 'next';
import { Suspense } from 'react';
import { DiscoverView } from '@/components/marketplace/discover-view';

export const metadata: Metadata = {
  title: 'Discover campaigns',
  description: 'Browse live creator campaigns in India by platform, category and reward model.',
};

/** Public Discover marketplace (MS §10.2). Filters are read from the URL on the client. */
export default function DiscoverPage() {
  return (
    <Suspense>
      <DiscoverView variant="public" />
    </Suspense>
  );
}
