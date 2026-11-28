'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Alert, Button, Card, SimulatedBadge, Skeleton, StatTile, useToast } from '@clipx/ui';
import { api, ApiError, idempotencyKey } from '@/lib/api';
import { money, whenIst } from './format';
import { ANALYTICS_PERMISSION, BUDGET_RESTRICTED, TAP, campaignCan, errText } from './shared';
import type { BudgetDto, CampaignDetail } from './types';

const FUNDABLE = new Set(['APPROVED', 'FUNDING_REQUIRED']);

const availability = (s: string | undefined) =>
  s === 'available_with_tracking_phase_3' ? 'Arrives with content tracking' : 'Not tracked yet';

/**
 * GET /campaigns/:id/budget needs analytics:read (D-035); without it the request is never sent
 * and the screens fall back to the figures on the campaign detail (null when restricted).
 */
export function useCampaignBudget(id: string, enabled = true) {
  return useQuery({
    queryKey: ['campaign-budget', id],
    queryFn: () => api<BudgetDto>(`/campaigns/${id}/budget`),
    enabled,
  });
}

/** Short explanation in place of budget figures the viewer's role cannot see. */
function Restricted() {
  return <p className="text-sm text-fg-secondary">{BUDGET_RESTRICTED}</p>;
}

/**
 * Funding (D-022). In Phase 2 nothing is ever really funded: in test environments a
 * simulated record can be added; it always carries the label returned by the API.
 */
export function FundingCard({ campaign }: { campaign: CampaignDetail }) {
  const canRead = campaignCan(campaign, ANALYTICS_PERMISSION);
  const budget = useCampaignBudget(campaign.id, canRead);
  const qc = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disabledHere, setDisabledHere] = useState(false);
  const key = useRef(idempotencyKey());
  const canFund = campaignCan(campaign, 'billing:fund');

  const record = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/campaigns/${campaign.id}/sandbox-funding`, {
        method: 'POST',
        body: {},
        headers: { 'Idempotency-Key': key.current },
      });
      key.current = idempotencyKey();
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['campaign-budget', campaign.id] }),
        qc.invalidateQueries({ queryKey: ['campaign', campaign.id] }),
        qc.invalidateQueries({ queryKey: ['campaign-history', campaign.id] }),
        qc.invalidateQueries({ queryKey: ['campaign-activity', campaign.id] }),
      ]);
      toast('Simulated funding recorded. No money moved.', 'success');
    } catch (e) {
      key.current = idempotencyKey();
      if (e instanceof ApiError && e.status === 404) {
        setDisabledHere(true);
      } else {
        setError(errText(e, 'Could not record simulated funding. Please try again.'));
      }
    } finally {
      setBusy(false);
    }
  };

  // Without analytics:read the campaign detail carries the funding only while the campaign is
  // publicly visible (anyone can see it then); otherwise it is null and restricted.
  const f = canRead ? budget.data?.funding : campaign.budget.funding;
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-fg">Funding</h2>
      {!canRead && (campaign.budget.restricted || !f) ? (
        <Restricted />
      ) : canRead && budget.isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : canRead && budget.error ? (
        <p className="text-sm text-fg-secondary">
          Funding status could not be loaded. {errText(budget.error, '')}
        </p>
      ) : f?.status === 'simulated_funded' ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-fg-secondary">Simulated funding recorded</p>
          <p className="tabular text-2xl font-semibold text-fg">
            {money(f.simulatedAmountMinor) ?? 'Not available'}
          </p>
          <div>
            <SimulatedBadge label={f.label} />
          </div>
          <p className="text-xs text-fg-muted">Recorded {whenIst(f.recordedAt)}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-fg">No funding recorded.</p>
          {FUNDABLE.has(campaign.status) ? (
            disabledHere ? (
              <Alert tone="info">Simulated funding is not enabled in this environment.</Alert>
            ) : canFund ? (
              <>
                <p className="text-sm text-fg-secondary">
                  Real funding arrives with payments. In a test environment you can record simulated
                  funding for the requested budget so the campaign can be published. No money moves.
                </p>
                <div>
                  <Button variant="secondary" className={TAP} loading={busy} onClick={record}>
                    Record simulated funding (test environment)
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-sm text-fg-secondary">
                Only organization owners and admins can record funding.
              </p>
            )
          ) : (
            <p className="text-sm text-fg-secondary">
              {campaign.status === 'DRAFT' || campaign.status === 'PENDING_REVIEW'
                ? 'Funding is recorded after the campaign is approved.'
                : 'Real funding arrives with payments.'}
            </p>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
      )}
    </Card>
  );
}

/** Budget: the requested amount; spend figures need Phase 3 data and are never invented. */
export function BudgetCard({ campaign }: { campaign: CampaignDetail }) {
  const canRead = campaignCan(campaign, ANALYTICS_PERMISSION);
  const budget = useCampaignBudget(campaign.id, canRead);
  const b = canRead ? budget.data : undefined;
  const note = availability(b?.availability ?? campaign.budget.availability);
  if (!canRead && campaign.budget.restricted) {
    return (
      <Card className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-fg">Budget</h2>
        <Restricted />
      </Card>
    );
  }
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-fg">Budget</h2>
      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2">
        <StatTile
          label="Requested reward budget"
          value={
            money(b?.requestedRewardBudgetMinor ?? campaign.budget.requestedRewardBudgetMinor) ??
            'Not set'
          }
          note="Requested amount, not a payment"
        />
        <StatTile label="Committed rewards" value={money(b?.committedMinor)} note={note} />
        <StatTile label="Rewarded so far" value={money(b?.rewardedMinor)} note={note} />
        <StatTile label="Remaining budget" value={money(b?.remainingMinor)} note={note} />
      </div>
      {canRead && budget.error && (
        <p className="text-xs text-fg-secondary">
          Live budget figures could not be loaded. {errText(budget.error, '')}
        </p>
      )}
    </Card>
  );
}
