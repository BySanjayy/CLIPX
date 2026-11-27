/**
 * Phase 2 acceptance criterion 21: every declared notification type either has a producer or
 * is explicitly gated. Gated types (GATED_NOTIFICATION_TYPES, today only
 * `campaign_recommendation`) are listed as unavailable, cannot be changed through PATCH
 * (403 FEATURE_DISABLED with details.type) and notify() never writes a row or an email for
 * them. Real PostgreSQL via the shared harness.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GATED_NOTIFICATION_TYPES, NOTIFICATION_TYPES } from '@clipx/contracts';
import { notify } from './lib/notify';
import { setupApi, type ApiHarness, type TestClient } from './test-helpers';

let h: ApiHarness;
let c: TestClient;
let userId: string;

beforeAll(async () => {
  h = await setupApi();
  const email = `gating-${Date.now().toString(36)}@example.com`;
  c = await h.registerVerifiedUser(email);
  userId = await h.userId(email);
}, 180_000);
afterAll(async () => h?.close());

const GATED = Object.keys(GATED_NOTIFICATION_TYPES);

describe('gated notification types (criterion 21)', () => {
  it('gates campaign_recommendation and nothing that has a producer', () => {
    expect(GATED).toEqual(['campaign_recommendation']);
    // campaign_ending is emitted by close-submissions, so it must stay available.
    expect(GATED).not.toContain('campaign_ending');
    for (const t of GATED) expect(NOTIFICATION_TYPES as readonly string[]).toContain(t);
  });

  it('lists every type with `available`, false only for gated types', async () => {
    const res = await c.get('/api/v1/notification-preferences').expect(200);
    const prefs = res.body.data.preferences as { type: string; available: boolean }[];
    expect(prefs.map((p) => p.type)).toEqual([...NOTIFICATION_TYPES]);
    for (const p of prefs) expect(p.available).toBe(!GATED.includes(p.type));
  });

  it('refuses a PATCH naming a gated type with 403 FEATURE_DISABLED and stores nothing', async () => {
    const res = await c
      .patch('/api/v1/notification-preferences', {
        preferences: [
          { type: 'campaign_paused', email: false },
          { type: 'campaign_recommendation', inApp: false },
        ],
      })
      .expect(403);
    expect(res.body.error.code).toBe('FEATURE_DISABLED');
    expect(res.body.error.details).toEqual({ type: 'campaign_recommendation' });
    // All or nothing: the available type in the same request was not saved either.
    expect(await h.db.notificationPreference.count({ where: { userId } })).toBe(0);
    expect(
      await h.db.auditLog.count({
        where: { action: 'notification_preferences.updated', entityId: userId },
      }),
    ).toBe(0);

    // Available types still save normally.
    await c
      .patch('/api/v1/notification-preferences', {
        preferences: [{ type: 'campaign_ending', email: false }],
      })
      .expect(200);
    expect(
      await h.db.notificationPreference.findUniqueOrThrow({
        where: { userId_type: { userId, type: 'campaign_ending' } },
      }),
    ).toMatchObject({ inApp: true, email: false });
  });

  it('notify() writes no notification and no email for a gated type', async () => {
    const dedupeKey = `campaign_recommendation:${Date.now()}`;
    await h.db.$transaction((tx) =>
      notify(tx, {
        userId,
        type: 'campaign_recommendation',
        title: 'Campaigns for you',
        body: 'A campaign matches your categories.',
        dedupeKey,
      }),
    );
    expect(
      await h.db.notification.count({ where: { userId, type: 'campaign_recommendation' } }),
    ).toBe(0);
    expect(
      await h.db.outboxEvent.count({
        where: {
          topic: 'email.notification',
          aggregateId: userId,
          payload: { path: ['dedupeKey'], equals: dedupeKey },
        },
      }),
    ).toBe(0);

    // An available type through the same path is delivered (sanity check of the harness).
    await h.db.$transaction((tx) =>
      notify(tx, {
        userId,
        type: 'campaign_paused',
        title: 'Campaign paused',
        body: 'A campaign you joined was paused.',
        dedupeKey: `campaign_paused:${Date.now()}`,
      }),
    );
    expect(await h.db.notification.count({ where: { userId, type: 'campaign_paused' } })).toBe(1);
  });
});
