import type { Metadata } from 'next';
import { InvitationResponse } from '@/components/marketplace/invitation-response';

// The token is a secret: never send this URL on as a Referer.
export const metadata: Metadata = { title: 'Campaign invitation', referrer: 'no-referrer' };

export default async function CampaignInvitationPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return (
    <>
      <h1 className="mb-4 text-2xl font-bold text-fg">Private campaign invitation</h1>
      <InvitationResponse token={token} />
    </>
  );
}
