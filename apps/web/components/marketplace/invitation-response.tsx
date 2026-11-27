'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { MembershipDto } from '@clipx/contracts';
import { Alert, Button, Skeleton } from '@clipx/ui';
import { api, ApiError } from '@/lib/api';
import { useSandboxConnections, useViewer } from './hooks';
import { JoinProblem } from './join-errors';

type Outcome =
  | { kind: 'accepted'; campaign: { id: string; slug: string; title: string } }
  | { kind: 'declined' }
  | { kind: 'error'; code: string; message: string };

/**
 * Private campaign invitation link (/campaign-invitations/[token]): POST
 * /campaign-invitations/:token/accept | decline. Requires a signed-in creator; signed-out
 * visitors log in and come back here through /login?next=.
 */
export function InvitationResponse({ token }: { token: string }) {
  const viewer = useViewer();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const needsConnection =
    outcome?.kind === 'error' && outcome.code === 'SOCIAL_ACCOUNT_NOT_CONNECTED';
  const sandbox = useSandboxConnections(viewer.isCreator && needsConnection);
  const here = `/campaign-invitations/${encodeURIComponent(token)}`;
  const validToken = token.length >= 16 && token.length <= 200;

  const respond = async (action: 'accept' | 'decline') => {
    setBusy(action);
    setOutcome(null);
    try {
      const path = `/campaign-invitations/${encodeURIComponent(token)}/${action}`;
      if (action === 'accept') {
        const r = await api<{
          campaign: { id: string; slug: string; title: string };
          membership: MembershipDto;
        }>(path, { method: 'POST' });
        setOutcome({ kind: 'accepted', campaign: r.campaign });
        void qc.invalidateQueries({ queryKey: ['my-campaigns'] });
        void qc.invalidateQueries({ queryKey: ['creator-dashboard'] });
      } else {
        await api(path, { method: 'POST' });
        setOutcome({ kind: 'declined' });
      }
    } catch (e) {
      setOutcome(
        e instanceof ApiError
          ? { kind: 'error', code: e.code, message: e.message }
          : { kind: 'error', code: 'INTERNAL_ERROR', message: 'Something went wrong. Try again.' },
      );
    } finally {
      setBusy(null);
    }
  };

  if (viewer.loading) {
    return (
      <div aria-busy="true">
        <span className="sr-only">Checking your session</span>
        <Skeleton className="h-24" />
      </div>
    );
  }
  if (!validToken) {
    return (
      <Alert tone="danger">
        This invitation link is incomplete. Open it again from the message.
      </Alert>
    );
  }
  if (!viewer.user) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-fg-secondary">
          A brand has invited you to a private campaign. Log in with your creator account to see it
          and respond. You will come straight back here.
        </p>
        <Button asChild className="h-11">
          <Link href={`/login?next=${encodeURIComponent(here)}`}>Log in to respond</Link>
        </Button>
        <p className="text-sm text-fg-secondary">
          New to CLIPX?{' '}
          <Link
            href="/register/creator"
            className="font-medium text-primary-ink underline underline-offset-4"
          >
            Create a creator account
          </Link>
          , verify your email, then open this link again.
        </p>
      </div>
    );
  }
  if (!viewer.isCreator) {
    return (
      <Alert tone="warning">
        Campaign invitations are for creator accounts. Log in with your creator account to respond.
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div aria-live="polite" className="flex flex-col gap-3">
        {outcome?.kind === 'accepted' && (
          <Alert tone="success" className="flex flex-col items-start gap-2">
            <span>
              You joined <strong>{outcome.campaign.title}</strong>.
            </span>
            <Link
              href={`/creator/campaigns/${outcome.campaign.id}`}
              className="font-medium text-primary-ink underline underline-offset-4"
            >
              Open the campaign
            </Link>
          </Alert>
        )}
        {outcome?.kind === 'declined' && <Alert tone="info">You declined this invitation.</Alert>}
        {outcome?.kind === 'error' && (
          <JoinProblem
            code={outcome.code}
            message={outcome.message}
            sandboxAvailable={!!sandbox.data}
            tone="danger"
          />
        )}
      </div>
      {outcome?.kind !== 'accepted' && outcome?.kind !== 'declined' && (
        <>
          <p className="text-sm text-fg-secondary">
            A brand has invited you to a private campaign. Accepting runs the same eligibility
            checks as joining any campaign. Declining does not affect other campaigns.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              className="h-11"
              loading={busy === 'accept'}
              disabled={busy !== null}
              onClick={() => void respond('accept')}
            >
              Accept and join
            </Button>
            <Button
              variant="secondary"
              className="h-11"
              loading={busy === 'decline'}
              disabled={busy !== null}
              onClick={() => void respond('decline')}
            >
              Decline
            </Button>
          </div>
        </>
      )}
      <Link href="/creator" className="text-sm text-fg-secondary underline underline-offset-4">
        Go to your creator home
      </Link>
    </div>
  );
}
