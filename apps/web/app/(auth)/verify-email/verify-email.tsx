'use client';

import { TokenAction } from '@/components/auth-forms';
import { ReferralPendingNote } from '@/components/referral-claim';

const path = () => '/auth/email/verification/confirm';

export function VerifyEmail() {
  return (
    <>
      <TokenAction
        path={path}
        success="Your email is verified. You can now log in."
        failure="This verification link is invalid or has expired. Log in to request a new one."
      />
      <ReferralPendingNote />
    </>
  );
}
