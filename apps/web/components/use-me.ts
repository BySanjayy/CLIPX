'use client';

import { useQuery } from '@tanstack/react-query';
import type { MeResponse, Workspace } from '@clipx/contracts';
import { api, ApiError } from '@/lib/api';

export function useMe() {
  return useQuery<MeResponse | null>({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api<MeResponse>('/me');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
  });
}

export function useWorkspaces(enabled: boolean) {
  return useQuery({
    queryKey: ['workspaces'],
    queryFn: () => api<Workspace[]>('/me/workspaces'),
    enabled,
  });
}

export function usePermissions(enabled: boolean) {
  return useQuery({
    queryKey: ['permissions'],
    queryFn: () =>
      api<{
        platform: string[];
        organization: { organizationId: string; role: string; permissions: string[] } | null;
      }>('/me/permissions'),
    enabled,
  });
}
