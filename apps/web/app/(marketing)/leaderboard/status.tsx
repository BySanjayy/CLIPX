'use client';

import { useQuery } from '@tanstack/react-query';
import { Container, EmptyState } from '@clipx/ui';
import { api } from '@/lib/api';

/** Rankings need verified tracking data (Phase 3); never shows invented entries. */
export function LeaderboardStatus() {
  const q = useQuery({
    queryKey: ['leaderboard'],
    queryFn: () => api<{ status: string; reason: string; optedInCreators: number }>('/leaderboard'),
  });
  return (
    <Container className="py-12">
      <EmptyState
        title="Rankings are not available yet"
        description={
          q.data
            ? `${q.data.reason} ${q.data.optedInCreators} creator(s) have opted in so far.`
            : 'Rankings will use verified results once view tracking launches.'
        }
      />
    </Container>
  );
}
