import { EmptyState } from '@clipx/ui';
import { Hourglass } from 'lucide-react';

/** Shell page for screens that become functional in a later phase (D-003). Not a released screen. */
export function ComingSoon({ title, phase }: { title: string; phase: number }) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">{title}</h1>
      <EmptyState
        icon={<Hourglass className="size-8" />}
        title="Not available yet"
        description={`This area is part of the build plan for phase ${phase}. Nothing here is live.`}
      />
    </div>
  );
}
