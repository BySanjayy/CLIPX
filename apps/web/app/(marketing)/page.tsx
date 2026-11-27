import { BadgeCheck, Eye, IndianRupee, Link2, ShieldCheck, Video } from 'lucide-react';
import { PayoutBadge, Container } from '@clipx/ui';
import { HomeHero } from '@/components/marketing/hero';
import { CtaBand, FeatureGrid, PendingContent, Steps } from '@/components/marketing/sections';

export default function HomePage() {
  return (
    <>
      <HomeHero />
      <Steps
        title="How CLIPX works"
        steps={[
          {
            title: 'Brands fund a campaign',
            body: 'Set the brief, platforms, reward model and budget.',
          },
          {
            title: 'Creators join and post',
            body: 'Pick a campaign, follow the brief, and publish on your own accounts.',
          },
          {
            title: 'Views are verified',
            body: 'Connected accounts and submissions are checked before anything is paid.',
          },
          {
            title: 'Earnings are settled',
            body: 'Approved earnings move to your balance on a clear schedule.',
          },
        ]}
      />
      <FeatureGrid
        title="Built for trust on both sides"
        features={[
          {
            icon: Eye,
            title: 'Verified views',
            body: 'Rewards follow measured results from connected accounts, not screenshots.',
          },
          {
            icon: ShieldCheck,
            title: 'Fraud checks',
            body: 'Suspicious activity is reviewed before money moves.',
          },
          {
            icon: IndianRupee,
            title: 'INR first',
            body: 'Budgets, rates and earnings are shown in rupees, down to the paisa.',
          },
          {
            icon: Link2,
            title: 'Your accounts, your content',
            body: 'Creators post on their own profiles and keep ownership of their work.',
          },
          {
            icon: BadgeCheck,
            title: 'Clear review',
            body: 'Brands approve or reject each submission against the brief.',
          },
          {
            icon: Video,
            title: 'Many formats',
            body: 'Clipping, UGC and other short-form content in one place.',
          },
        ]}
      />
      <section className="bg-surface">
        <Container className="py-16">
          <h2 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">Reward models</h2>
          <p className="mt-3 max-w-2xl text-fg-secondary">
            Each campaign uses one model, shown on every campaign card.
          </p>
          <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ['cpm', 'Paid per 1,000 verified views, up to the campaign budget.'],
                ['per_post', 'A fixed amount for each approved post.'],
                ['retainer', 'A recurring arrangement for an agreed set of deliverables.'],
                ['pool', 'A shared budget split among top-performing submissions.'],
              ] as const
            ).map(([model, body]) => (
              <li key={model} className="flex flex-col gap-2 rounded-card border border-line p-5">
                <PayoutBadge model={model} className="self-start" />
                <p className="text-sm text-fg-secondary">{body}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>
      <PendingContent
        title="Brands and creators on CLIPX"
        reason="Customer logos, testimonials and results will appear here once real, approved examples exist. We do not show invented ones."
      />
      <CtaBand
        title="Ready to start?"
        body="Create a free account. Campaigns and payouts open in later releases."
        href="/register"
        label="Create account"
      />
    </>
  );
}
