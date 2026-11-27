// Phase 2 workstreams (f) and (g): routers mounted in app.ts.
//   /notifications, /notification-preferences  -> notifications.ts (MS §41)
//   /support, /admin/support                   -> support.ts (MS §44 Support, §43, §10.4)
//   /referrals, /leaderboard                   -> referrals.ts (MS §44 Creator growth)

export { notificationPreferenceRoutes, notificationRoutes } from './notifications';
export { adminSupportRoutes, supportRoutes } from './support';
export { leaderboardRoutes, referralRoutes } from './referrals';
