'use client';

import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Download } from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  CursorPagination,
  DataTable,
  Label,
  Select,
  Skeleton,
} from '@clipx/ui';
import { apiWithMeta } from '@/lib/api';
import { JOINED_VIA_LABEL, human, whenIst } from './format';
import {
  ANALYTICS_PERMISSION,
  EXPORT_RESTRICTED,
  LoadError,
  TAP,
  campaignCan,
  downloadExport,
  errText,
  firstPage,
  nextPage,
  prevPage,
  type CursorState,
} from './shared';
import type { CampaignDetail, MemberDto } from './types';

const MEMBER_STATUS = ['ACTIVE', 'LEFT', 'REMOVED'] as const;
const MEMBER_LABEL: Record<string, string> = { ACTIVE: 'Active', LEFT: 'Left', REMOVED: 'Removed' };

/** Creators tab: campaign members (GET /campaigns/:id/creators) and the CSV export. */
export function MembersTab({ campaign }: { campaign: CampaignDetail }) {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState<CursorState>(firstPage);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const selectId = useId();
  // D-035: GET /campaigns/:id/export needs analytics:read, so the action is only offered then.
  const canExport = campaignCan(campaign, ANALYTICS_PERMISSION);
  const q = useQuery({
    queryKey: ['campaign-creators', campaign.id, status, page.cursor],
    queryFn: () => {
      const qs = new URLSearchParams({ limit: '25' });
      if (status) qs.set('status', status);
      if (page.cursor) qs.set('cursor', page.cursor);
      return apiWithMeta<MemberDto[]>(`/campaigns/${campaign.id}/creators?${qs}`);
    },
  });

  const exportCsv = async () => {
    setExporting(true);
    setExportError(null);
    try {
      await downloadExport(campaign.id, campaign.slug);
    } catch (e) {
      setExportError(errText(e, 'The export did not download. Please try again.'));
    } finally {
      setExporting(false);
    }
  };

  const rows = q.data?.data ?? [];
  const next = q.data?.meta?.pagination?.nextCursor ?? null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex w-full flex-col gap-1.5 sm:w-56">
          <Label htmlFor={selectId}>Membership status</Label>
          <Select
            id={selectId}
            className={TAP}
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(firstPage);
            }}
          >
            <option value="">All</option>
            {MEMBER_STATUS.map((s) => (
              <option key={s} value={s}>
                {MEMBER_LABEL[s]}
              </option>
            ))}
          </Select>
        </div>
        {canExport ? (
          <Button variant="secondary" className={TAP} loading={exporting} onClick={exportCsv}>
            <Download className="size-4" aria-hidden /> Export creators (CSV)
          </Button>
        ) : (
          <p className="max-w-sm text-sm text-fg-secondary">{EXPORT_RESTRICTED}</p>
        )}
      </div>
      {exportError && <Alert tone="danger">{exportError}</Alert>}
      {q.isLoading ? (
        <Skeleton className="h-40 w-full" />
      ) : q.error ? (
        <LoadError what="the creators" error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          <DataTable
            caption="Creators in this campaign"
            rows={rows}
            rowKey={(m) => m.id}
            empty={
              status
                ? 'No creators with this membership status.'
                : 'No creators have joined yet. They appear here once the campaign is live.'
            }
            columns={[
              {
                key: 'creator',
                header: 'Creator',
                cell: (m) => (
                  <span className="flex flex-col">
                    <span className="font-medium">{m.displayName}</span>
                    {m.handle && <span className="text-xs text-fg-secondary">@{m.handle}</span>}
                  </span>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                cell: (m) => (
                  <Badge
                    tone={m.status === 'ACTIVE' ? 'success' : 'neutral'}
                    className="border border-line"
                  >
                    {MEMBER_LABEL[m.status] ?? human(m.status)}
                  </Badge>
                ),
              },
              {
                key: 'via',
                header: 'Joined via',
                cell: (m) => JOINED_VIA_LABEL[m.joinedVia] ?? human(m.joinedVia),
              },
              { key: 'joined', header: 'Joined', cell: (m) => whenIst(m.joinedAt) },
              {
                key: 'rules',
                header: 'Accepted rules',
                cell: (m) =>
                  m.acceptedRuleVersionNumber != null
                    ? `Version ${m.acceptedRuleVersionNumber}`
                    : 'Not recorded',
              },
            ]}
          />
          <CursorPagination
            label="Creator pages"
            hasPrevious={page.stack.length > 0}
            hasNext={!!next}
            onPrevious={() => setPage(prevPage(page))}
            onNext={() => next && setPage(nextPage(page, next))}
          />
        </>
      )}
    </div>
  );
}
