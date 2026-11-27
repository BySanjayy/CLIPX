import { Suspense } from 'react';
import { AcceptInvite } from './accept-invite';

export const metadata = { title: 'Accept invitation' };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <>
      <h1 className="mb-4 text-2xl font-bold text-fg">Workspace invitation</h1>
      <Suspense>
        <AcceptInvite token={token} />
      </Suspense>
    </>
  );
}
