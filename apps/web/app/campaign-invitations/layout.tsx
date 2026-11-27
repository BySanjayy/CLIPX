import Link from 'next/link';
import { Logo } from '@clipx/ui';

/** Landing layout for private campaign invitation links (light theme, like the auth area). */
export default function CampaignInvitationLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-theme="light"
      className="flex min-h-dvh flex-col items-center justify-center bg-bg px-4 py-12"
    >
      <Link href="/" className="mb-8" aria-label="CLIPX home">
        <Logo />
      </Link>
      <main
        id="main"
        className="w-full max-w-md rounded-card-lg border border-line bg-surface p-6 sm:p-8"
      >
        {children}
      </main>
    </div>
  );
}
