import type { Metadata } from 'next';
import { BarChart3, CheckCircle2, Users, Wallet } from 'lucide-react';
import { CtaBand, FeatureGrid, PageHero, Steps } from '@/components/marketing/sections';

export const metadata: Metadata = { title: 'For brands' };

export default function BrandsPage() {
  return (
    <>
      <PageHero
        eyebrow="For brands"
        title="Pay for results, not promises."
        lead="Launch a campaign, let many creators post about it, and pay only for content and views you approve."
        primary={{ href: '/register/brand', label: 'Create a brand account' }}
        secondary={{ href: '/pricing', label: 'See pricing' }}
      />
      <FeatureGrid
        title="What brands get"
        features={[
          {
            icon: Users,
            title: 'Many creators at once',
            body: 'Open your brief to the marketplace or invite specific creators.',
          },
          {
            icon: CheckCircle2,
            title: 'Review every submission',
            body: 'Approve, reject or request changes against your brief.',
          },
          {
            icon: BarChart3,
            title: 'Campaign analytics',
            body: 'Follow views, spend and submissions per campaign.',
          },
          {
            icon: Wallet,
            title: 'Budget control',
            body: 'Rewards stop when the campaign budget is used up.',
          },
        ]}
      />
      <Steps
        title="Launch a campaign"
        steps={[
          {
            title: 'Create your workspace',
            body: 'Add your brand and invite your team with the right roles.',
          },
          {
            title: 'Write the brief',
            body: 'Choose content type, platforms, rules and reward model.',
          },
          { title: 'Fund it', body: 'Add the campaign budget before it goes live.' },
          {
            title: 'Review and pay',
            body: 'Approve submissions; verified results are settled automatically.',
          },
        ]}
      />
      <CtaBand
        title="Bring your brand to creators."
        body="Set up your workspace and team today."
        href="/register/brand"
        label="Get started"
      />
    </>
  );
}
