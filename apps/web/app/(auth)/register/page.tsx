import Link from 'next/link';
import { Suspense } from 'react';
import { Building2, Sparkles, Users } from 'lucide-react';
import { ReferralSignupNote } from '@/components/referral-claim';
import { normaliseReferralCode } from '@/lib/referral-code';

export const metadata = { title: 'Create account' };

const OPTIONS = [
  {
    href: '/register/creator',
    icon: Sparkles,
    title: 'I am a creator or clipper',
    body: 'Join campaigns and earn from your content.',
  },
  {
    href: '/register/brand',
    icon: Building2,
    title: 'I represent a brand',
    body: 'Fund campaigns and review creator content.',
  },
  {
    href: '/register/brand?type=agency',
    icon: Users,
    title: 'I run an agency',
    body: 'Agency workspaces open in phase 2; start with a brand account for now.',
  },
];

/** Keeps a valid ?ref= referral code on the next step (R-3), as well as in browser storage. */
const withRef = (href: string, ref: string | null) =>
  ref ? `${href}${href.includes('?') ? '&' : '?'}ref=${encodeURIComponent(ref)}` : href;

export default async function RegisterChooserPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = (await searchParams).ref;
  const ref = normaliseReferralCode(typeof raw === 'string' ? raw : null);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-fg">Create your account</h1>
      <Suspense fallback={null}>
        <ReferralSignupNote />
      </Suspense>
      <ul className="flex flex-col gap-3">
        {OPTIONS.map((o) => (
          <li key={o.href}>
            <Link
              href={withRef(o.href, ref)}
              className="flex items-start gap-3 rounded-card border border-line p-4 hover:border-primary"
            >
              <o.icon className="mt-0.5 size-5 text-primary-ink" aria-hidden />
              <span>
                <span className="block font-semibold text-fg">{o.title}</span>
                <span className="block text-sm text-fg-secondary">{o.body}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-sm text-fg-secondary">
        Already have an account?{' '}
        <Link href="/login" className="text-primary-ink underline">
          Log in
        </Link>
      </p>
    </div>
  );
}
