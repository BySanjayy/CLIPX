import { Suspense } from 'react';
import { SupportScreen } from '@/components/engagement-screens';

export default function Page() {
  return (
    <Suspense>
      <SupportScreen basePath="/creator/support" />
    </Suspense>
  );
}
