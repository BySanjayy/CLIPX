/**
 * @clipx/integrations — provider adapters behind interfaces.
 * Phase 2: funding gate (unfunded / sandbox, D-022), platform connection check
 * (unavailable / sandbox, D-023), local storage + scanner (D-025).
 * Real Razorpay, social platform and S3 adapters arrive in Phases 3-4.
 */
export * from './funding';
export * from './platform-connections';
export * from './storage';
