import { Badge, Card } from '@clipx/ui';
import { AccountSettings } from '@/components/account-settings';

/**
 * /agency/settings: account settings plus the gated agency fee tiers (REQ-44.02, flag
 * `agency.fee_tiers`; the API answers FEATURE_DISABLED). Labelled, never interactive
 * (acceptance criterion 31).
 */
export default function AgencySettingsPage() {
  return (
    <div className="flex flex-col gap-6">
      <AccountSettings />
      <section aria-labelledby="agency-fee-tiers" className="max-w-2xl">
        <Card className="flex flex-col gap-2">
          <h2
            id="agency-fee-tiers"
            className="flex flex-wrap items-center gap-2 text-lg font-semibold text-fg"
          >
            Agency fee tiers
            <Badge className="border border-line">Not available yet</Badge>
          </h2>
          <p className="text-sm text-fg-secondary">
            Fee tiers for client campaigns need payments, which are not part of this release.
            Nothing is charged or calculated for your clients.
          </p>
        </Card>
      </section>
    </div>
  );
}
