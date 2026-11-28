import { Suspense } from 'react';
import { AdminSupportScreen } from '@/components/engagement-screens';

export default function Page() {
  return (
    <Suspense>
      <AdminSupportScreen />
    </Suspense>
  );
}
