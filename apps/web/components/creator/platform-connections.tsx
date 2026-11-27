'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ENABLED_PLATFORMS, type Platform } from '@clipx/contracts';
import { Alert, Badge, Button, SimulatedBadge, Skeleton, useToast } from '@clipx/ui';
import { api } from '@/lib/api';
import { PLATFORM_LABEL } from '@/components/marketplace/format';
import { errorText, useSandboxConnections, useViewer } from '@/components/marketplace/hooks';

/**
 * Platform connections. Real social integrations arrive in Phase 3. In local/test only, the
 * API offers simulated connections (D-023: platform + status, never an account name,
 * follower or view count). When the sandbox route 404s, no controls are shown.
 */
export function PlatformConnections() {
  const viewer = useViewer();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useSandboxConnections(viewer.isCreator);
  const done = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['sandbox-connections'] }),
      qc.invalidateQueries({ queryKey: ['membership'] }),
      qc.invalidateQueries({ queryKey: ['discover'] }),
      qc.invalidateQueries({ queryKey: ['onboarding'] }),
      qc.invalidateQueries({ queryKey: ['creator-dashboard'] }),
    ]);
  const add = useMutation({
    mutationFn: (platform: Platform) =>
      api('/sandbox/platform-connections', { method: 'POST', body: { platform } }),
    onSuccess: async (_d, platform) => {
      toast(`Simulated ${PLATFORM_LABEL[platform]} connection added.`, 'success');
      await done();
    },
    onError: (e) => toast(errorText(e, 'Could not add the simulated connection.'), 'danger'),
  });
  const remove = useMutation({
    mutationFn: (platform: Platform) =>
      api(`/sandbox/platform-connections/${platform.toLowerCase()}`, { method: 'DELETE' }),
    onSuccess: async (_d, platform) => {
      toast(`Simulated ${PLATFORM_LABEL[platform]} connection removed.`, 'success');
      await done();
    },
    onError: (e) => toast(errorText(e, 'Could not remove the simulated connection.'), 'danger'),
  });

  if (viewer.loading || q.isLoading) return <Skeleton className="h-24" />;
  if (!viewer.isCreator) {
    return (
      <p className="text-sm text-fg-secondary">Platform connections are for creator accounts.</p>
    );
  }
  if (q.error) {
    return <Alert tone="danger">{errorText(q.error, 'Connections could not be loaded.')}</Alert>;
  }
  if (!q.data) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-fg">Platform connections launch with social integrations.</p>
        <p className="text-sm text-fg-secondary">
          Until then you cannot connect YouTube or Instagram, so campaigns that need a connected
          account cannot be joined yet. You can still browse, save campaigns and set your
          preferences.
        </p>
        <ul className="flex flex-col divide-y divide-line">
          {ENABLED_PLATFORMS.map((p) => (
            <li key={p} className="flex min-h-11 items-center justify-between gap-3 py-2">
              <span className="text-sm font-medium text-fg">{PLATFORM_LABEL[p]}</span>
              <Badge>Available later</Badge>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  const connected = new Set(q.data.connections.map((c) => c.platform));
  return (
    <div className="flex flex-col gap-3">
      <Alert tone="warning">
        Test environment: these connections are simulated. They record only the platform, never an
        account name, followers or views, and they disappear when social integrations launch.
      </Alert>
      <ul className="flex flex-col divide-y divide-line">
        {ENABLED_PLATFORMS.map((p) => {
          const on = connected.has(p);
          return (
            <li key={p} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-fg">{PLATFORM_LABEL[p]}</span>
                {on ? <SimulatedBadge label={q.data!.label} /> : <Badge>Not connected</Badge>}
              </div>
              {on ? (
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  loading={remove.isPending && remove.variables === p}
                  onClick={() => remove.mutate(p)}
                >
                  Remove<span className="sr-only"> simulated {PLATFORM_LABEL[p]} connection</span>
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  loading={add.isPending && add.variables === p}
                  onClick={() => add.mutate(p)}
                >
                  Add simulated connection
                  <span className="sr-only"> for {PLATFORM_LABEL[p]} (test only)</span>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
