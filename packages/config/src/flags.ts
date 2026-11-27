/**
 * Runtime feature flags (D-029): the single source of truth for flag keys.
 * Convention: lowercase `<domain>.<capability>`, snake_case words. All seeded OFF.
 * Capabilities that also have an environment hard gate are on only when BOTH are on;
 * simulation gates are refused in production by `serverEnvSchema`.
 */
export const FEATURE_FLAGS = {
  'payments.real_money':
    'Real-money brand funding. OFF until provider, legal and accounting approval (D-013).',
  'payouts.real_money':
    'Real creator payouts. OFF until provider, legal and accounting approval (D-013).',
  'auth.google': 'Google sign-in. OFF until OAuth credentials are configured.',
  'auth.phone_otp': 'Phone OTP. OFF until an approved SMS provider is configured.',
  'auth.two_factor': 'TOTP two-factor authentication. Not implemented yet.',
  'sandbox.funding': 'Simulated campaign funding for local/test/staging (D-022). Never real money.',
  'sandbox.platform_connections': 'Simulated platform connection status for local/test (D-023).',
  'referrals.rewards': 'Referral rewards (money). Gated until Phase 3/4 (D-003).',
  'placements.paid': 'Paid featured placements (money). Gated until Phase 4 (D-003).',
  'agency.fee_tiers': 'Agency fee tiers (money). Gated until Phase 3 (D-003).',
  'uploads.enabled':
    'File uploads. Production gated until durable storage and malware scanning (D-025).',
} as const;

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;
export const FEATURE_FLAG_KEYS = Object.keys(FEATURE_FLAGS) as FeatureFlagKey[];
