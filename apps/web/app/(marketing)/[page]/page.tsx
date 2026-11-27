import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Container, Accordion, AccordionItem } from '@clipx/ui';
import { BRAND } from '@clipx/config/brand';
import { PageHero, PendingContent } from '@/components/marketing/sections';

/**
 * Simpler public pages from MS §9 that share one template. Pages needing real
 * data, approved copy or later-phase features say so instead of inventing content.
 */
const PAGES: Record<
  string,
  { title: string; lead: string; pending?: string; faq?: [string, string][] }
> = {
  agencies: {
    title: 'Run creator campaigns for your clients.',
    lead: 'Manage several brands, their campaigns and your team from one agency workspace.',
    pending: 'Agency client management opens in phase 2 of the build plan.',
  },
  pricing: {
    title: 'Simple, transparent pricing.',
    lead: 'Brands fund campaign budgets; platform fees are shown before you pay. Creators never pay to join.',
    pending:
      'Fee percentages are being finalised with our business and legal advisers and will be published here. No fee shown on this site is final.',
  },
  'how-it-works': {
    title: 'How CLIPX works',
    lead: 'Brands fund campaigns. Creators post content. Verified results are rewarded from the campaign budget.',
    faq: [
      [
        'Who funds the rewards?',
        'The brand funds each campaign budget before the campaign goes live.',
      ],
      [
        'How are views verified?',
        'Creators connect their social accounts so we can read view counts from the platform. Screenshots are not used to calculate earnings.',
      ],
      [
        'When do creators get paid?',
        'Approved earnings settle on a fixed schedule after a review window, then can be withdrawn to a verified payout account.',
      ],
      [
        'What happens when the budget runs out?',
        'The campaign stops accruing new rewards. Creators can always see remaining budget before joining.',
      ],
    ],
  },
  about: {
    title: `About ${BRAND.name}`,
    lead: `${BRAND.name} is a creator rewards marketplace built by ${BRAND.parentCompany} for India.`,
    pending: 'Company story and team details will be added with approved copy.',
  },
  discover: {
    title: 'Discover campaigns',
    lead: 'Browse live campaigns by platform, category and reward model.',
    pending: 'The public campaign marketplace opens in phase 2. No campaigns are live yet.',
  },
  help: {
    title: 'Help centre',
    lead: 'Answers to common questions about accounts, campaigns and payouts.',
    faq: [
      [
        'I did not get the verification email.',
        'Check your spam folder, then sign in and request a new link from the banner at the top of your workspace.',
      ],
      [
        'How do I reset my password?',
        'Use "Forgot password" on the login page. The link works once and expires after one hour.',
      ],
      [
        'Can I be a creator and a brand?',
        'Yes. One account can have a creator workspace and belong to brand or agency workspaces. Switch between them from the top bar.',
      ],
    ],
  },
  contact: {
    title: 'Contact us',
    lead: 'Questions about campaigns, partnerships or your account.',
    pending:
      'A contact form and support channels open in phase 2. Until then, existing users can reach us through their workspace.',
  },
  'brand-kit': {
    title: 'Brand kit',
    lead: 'Logos, colours and usage guidelines for press and partners.',
    pending:
      'The current logo is a placeholder. The approved brand kit with downloadable files will be published once the identity is final.',
  },
};

export function generateStaticParams() {
  return Object.keys(PAGES).map((page) => ({ page }));
}
export const dynamicParams = false;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ page: string }>;
}): Promise<Metadata> {
  const p = PAGES[(await params).page];
  return { title: p?.title ?? 'Not found' };
}

export default async function MarketingTemplatePage({
  params,
}: {
  params: Promise<{ page: string }>;
}) {
  const p = PAGES[(await params).page];
  if (!p) notFound();
  return (
    <>
      <PageHero title={p.title} lead={p.lead} />
      {p.faq && (
        <Container className="max-w-3xl py-12">
          <Accordion type="single" collapsible>
            {p.faq.map(([q, a]) => (
              <AccordionItem key={q} value={q} title={q}>
                {a}
              </AccordionItem>
            ))}
          </Accordion>
        </Container>
      )}
      {p.pending && <PendingContent title="Coming soon" reason={p.pending} />}
    </>
  );
}
