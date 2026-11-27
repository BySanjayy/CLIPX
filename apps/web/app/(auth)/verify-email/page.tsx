import { Suspense } from 'react';
import { VerifyEmail } from './verify-email';

export const metadata = { title: 'Verify email' };

export default function VerifyEmailPage() {
  return (
    <>
      <h1 className="mb-4 text-2xl font-bold text-fg">Verify your email</h1>
      <Suspense>
        <VerifyEmail />
      </Suspense>
    </>
  );
}
