import type { Metadata } from 'next';
import { Compass, IndianRupee, Link2, Scissors } from 'lucide-react';
import { CtaBand, FeatureGrid, PageHero, Steps } from '@/components/marketing/sections';

export const metadata: Metadata = { title: 'For creators' };

export default function CreatorsPage() {
  return (
    <>
      <PageHero
        eyebrow="For creators and clippers"
        title="Turn your reach into income."
        lead="Find funded campaigns, post on your own accounts, and earn from verified views."
        primary={{ href: '/register/creator', label: 'Join as a creator' }}
        secondary={{ href: '/how-it-works', label: 'How it works' }}
      />
      <FeatureGrid
        title="Why creators use CLIPX"
        features={[
          {
            icon: Compass,
            title: 'Funded campaigns',
            body: 'Campaigns show their reward model and remaining budget before you join.',
          },
          {
            icon: Scissors,
            title: 'Clip or create',
            body: 'Make original content or clip approved source material.',
          },
          {
            icon: Link2,
            title: 'Connect your accounts',
            body: 'Link Instagram, YouTube and other platforms so views can be verified.',
          },
          {
            icon: IndianRupee,
            title: 'Withdraw in INR',
            body: 'Earnings settle to your balance and are withdrawn to verified Indian payout accounts.',
          },
        ]}
      />
      <Steps
        title="Start in four steps"
        steps={[
          { title: 'Create your account', body: 'Sign up with your email and verify it.' },
          { title: 'Connect a platform', body: 'Link the social accounts you will post from.' },
          {
            title: 'Join a campaign',
            body: 'Read the brief and requirements, then join or apply.',
          },
          { title: 'Submit and earn', body: 'Submit your post link and track its earnings.' },
        ]}
      />
      <CtaBand
        title="Your next campaign is waiting."
        body="Sign up now; campaigns open in an upcoming release."
        href="/register/creator"
        label="Create creator account"
      />
    </>
  );
}
