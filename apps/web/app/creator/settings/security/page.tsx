import { AccountSettings } from '@/components/account-settings';

/** MS §9 /creator/settings/security: password change and device sessions (2FA is FEATURE_DISABLED). */
export default function SecuritySettingsPage() {
  return <AccountSettings />;
}
