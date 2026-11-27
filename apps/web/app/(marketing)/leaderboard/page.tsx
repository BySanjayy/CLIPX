import type { Metadata } from 'next';
import { LeaderboardStatus } from './status';
import { PageHero } from '@/components/marketing/sections';

export const metadata: Metadata = { title: 'Leaderboard' };

export default function LeaderboardPage() {
  return (
    <>
      <PageHero
        title="Creator leaderboard"
        lead="Opt-in rankings of creators by verified results."
      />
      <LeaderboardStatus />
    </>
  );
}
