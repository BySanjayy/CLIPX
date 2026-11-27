'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { createCampaignSchema } from '@clipx/contracts';
import { Alert, Breadcrumbs, Button, Card, EmptyState, Field, Input, Skeleton } from '@clipx/ui';
import { api, idempotencyKey } from '@/lib/api';
import { linkButton } from './campaign-list';
import { errText, LoadError, PageHeader, TAP, useActiveOrg } from './shared';
import type { CampaignDetail } from './types';

/** /brand/campaigns/new: creates a DRAFT with a title, then opens the builder. */
export function NewCampaignScreen() {
  const org = useActiveOrg();
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // One key per attempt so a double click or a network retry cannot create two drafts.
  const key = useRef(idempotencyKey());

  const crumbs = (
    <Breadcrumbs
      items={[{ label: 'Campaigns', href: '/brand/campaigns' }, { label: 'New campaign' }]}
    />
  );

  if (org.loading) return <Skeleton className="h-48 w-full max-w-xl" />;
  if (org.error) return <LoadError what="your organization" error={org.error} />;
  if (!org.orgId) {
    return (
      <EmptyState
        title="No organization selected"
        description="Switch to a brand organization from the top bar before creating a campaign."
        action={
          <Link href="/brand/organizations" className={linkButton('secondary')}>
            Go to organizations
          </Link>
        }
      />
    );
  }
  if (!org.can('campaign:create')) {
    return (
      <div className="flex flex-col gap-6">
        {crumbs}
        <PageHeader title="New campaign" />
        <Alert tone="info">
          Your role in this organization cannot create campaigns. Ask an owner or admin.
        </Alert>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsed = createCampaignSchema.shape.title.safeParse(title);
    if (!parsed.success) {
      setError('Enter a title of 3 to 120 characters');
      return;
    }
    setError(undefined);
    setBusy(true);
    try {
      const c = await api<CampaignDetail>('/campaigns', {
        method: 'POST',
        body: { organizationId: org.orgId, title: parsed.data },
        headers: { 'Idempotency-Key': key.current },
      });
      router.push(`/brand/campaigns/${c.id}/edit`);
    } catch (err) {
      key.current = idempotencyKey();
      setFormError(errText(err, 'Could not create the campaign. Please try again.'));
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {crumbs}
      <PageHeader
        title="New campaign"
        description="Start with a working title. You can change it later; everything else is set in the builder, which saves as you go."
      />
      <Card className="max-w-xl">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field id="new-campaign-title" label="Campaign title" error={error}>
            {(p) => (
              <Input
                {...p}
                className={TAP}
                value={title}
                maxLength={120}
                autoComplete="off"
                onChange={(e) => setTitle(e.target.value)}
              />
            )}
          </Field>
          {formError && <Alert tone="danger">{formError}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy} className={TAP}>
              Create draft
            </Button>
            <Link href="/brand/campaigns" className={linkButton('secondary')}>
              Cancel
            </Link>
          </div>
        </form>
      </Card>
    </div>
  );
}
