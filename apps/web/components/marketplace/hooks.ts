'use client';

import { useQuery } from '@tanstack/react-query';
import type { CategoryDto } from '@clipx/contracts';
import { api, ApiError } from '@/lib/api';
import { useMe } from '../use-me';
import type { SandboxConnectionsView } from './types';

/** Active campaign categories (admin-managed, MS §10.2). */
export function useCategories() {
  return useQuery({
    queryKey: ['campaign-categories'],
    queryFn: () => api<CategoryDto[]>('/campaign-categories'),
    staleTime: 5 * 60_000,
  });
}

/** The signed-in viewer, plus whether they hold the creator platform role. */
export function useViewer() {
  const me = useMe();
  const user = me.data ?? null;
  return {
    loading: me.isLoading,
    user,
    isCreator: !!user?.platformRoles.includes('creator'),
  };
}

/**
 * Simulated platform connections (D-023). The route 404s when the sandbox is off; that is
 * reported as `null` ("platform connections launch with social integrations"), not an error.
 */
export function useSandboxConnections(enabled: boolean) {
  return useQuery<SandboxConnectionsView | null>({
    queryKey: ['sandbox-connections'],
    enabled,
    retry: false,
    queryFn: async () => {
      try {
        return await api<SandboxConnectionsView>('/sandbox/platform-connections');
      } catch (e) {
        if (e instanceof ApiError && (e.status === 404 || e.status === 403)) return null;
        throw e;
      }
    },
  });
}

export const errorText = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.message : fallback;
