/**
 * P-7 (D-037): the state-transition triggers seen from the API. The exhaustive (from, to) pairs
 * and the lock races are in packages/database/src/state-transitions.integration.test.ts; here a
 * normal lifecycle still works with the triggers present, and a refusal that reaches the error
 * handler (a write that skipped the service's own check) is a 409, never a 500.
 */
import express from 'express';
import request from 'supertest';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadServerEnv } from '@clipx/config';
import { errorHandler, requestId } from './middleware/core';
import { brand, makeCampaign, type BrandActor } from './modules/marketplace/testing';
import { PASSWORD, setupApi, type ApiHarness, type TestClient } from './test-helpers';

const BASE = '/api/v1/campaigns';
const ADMIN = '/api/v1/admin/campaigns';
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

let h: ApiHarness;
let owner: BrandActor;
let reviewer: TestClient;
let keyN = 0;
const key = () => `state-transition-key-${++keyN}`;

beforeAll(async () => {
  h = await setupApi({ SANDBOX_FUNDING_ENABLED: 'true', ADMIN_APPROVALS_ENABLED: 'true' });
  await h.setFlag('sandbox.funding', true);
  owner = await brand(h, 'Transition Brand');
  reviewer = await h.registerVerifiedUser('transition-reviewer@example.com');
  await h.grantPlatformRole('transition-reviewer@example.com', 'platform_admin');
  await reviewer.post('/api/v1/auth/reauthenticate', { password: PASSWORD }).expect(200);
}, 240_000);

afterAll(async () => h?.close());

describe('a normal campaign lifecycle with the triggers present', () => {
  it('submit, approve, fund, publish, activate, pause, resume, suspend and reinstate', async () => {
    const c = owner.client;
    const created = await c
      .post(
        BASE,
        { organizationId: owner.orgId, title: 'Trigger Smoke' },
        { 'Idempotency-Key': key() },
      )
      .expect(201);
    const id = created.body.data.id as string;
    const saved = await c
      .patch(
        `${BASE}/${id}`,
        {
          shortDescription: 'Clip the best moments of our weekly podcast',
          description: 'Create short vertical clips from the episodes in the source material.',
          contentType: 'CLIPPING',
          rewardModel: 'CPM',
          rewardRules: { ratePerThousandViewsMinor: '10000' },
          platforms: ['YOUTUBE'],
          requirements: {
            requiredHashtags: ['#ad'],
            minDurationSeconds: 15,
            maxDurationSeconds: 90,
          },
          requestedRewardBudgetMinor: '500000',
          endsAt: days(30),
          visibility: 'PUBLIC',
        },
        { 'If-Match': String(created.body.data.version) },
      )
      .expect(200);
    let version = saved.body.data.version as number;
    const step = async (res: request.Response, status: string) => {
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.data.status).toBe(status);
      expect(res.body.data.version).toBe(version + 1);
      version = res.body.data.version;
    };

    await step(
      await c.post(`${BASE}/${id}/submit-for-review`, {
        expectedVersion: version,
        acceptContentRights: true,
        acceptCampaignPolicy: true,
        acceptCommercialTerms: true,
      }),
      'PENDING_REVIEW',
    );
    // C2 then C4 in one request: approval with no funding yet lands in FUNDING_REQUIRED.
    const approved = await reviewer.post(`${ADMIN}/${id}/approve`, {
      expectedVersion: version,
      reason: 'Meets the campaign policy',
    });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(approved.body.data.status).toBe('FUNDING_REQUIRED');
    version = approved.body.data.version;
    await c.post(`${BASE}/${id}/sandbox-funding`, {}, { 'Idempotency-Key': key() }).expect(201);
    await step(await c.post(`${BASE}/${id}/publish`, { expectedVersion: version }), 'SCHEDULED');
    // C7 stand-in (the campaign-scheduling job is tested in apps/worker): a valid pair.
    version = (
      await h.db.campaign.update({
        where: { id },
        data: { status: 'ACTIVE', version: { increment: 1 } },
      })
    ).version;
    await step(await c.post(`${BASE}/${id}/pause`, { expectedVersion: version }), 'PAUSED');
    await step(await c.post(`${BASE}/${id}/resume`, { expectedVersion: version }), 'ACTIVE');
    await step(
      await reviewer.post(`${ADMIN}/${id}/suspend`, {
        expectedVersion: version,
        reason: 'Reported content',
      }),
      'SUSPENDED',
    );
    expect((await h.db.campaign.findUniqueOrThrow({ where: { id } })).statusBeforeSuspension).toBe(
      'ACTIVE',
    );
    // C18: back to the recorded prior state, cleared in the same UPDATE.
    await step(
      await reviewer.post(`${ADMIN}/${id}/reinstate`, {
        expectedVersion: version,
        reason: 'Resolved',
      }),
      'ACTIVE',
    );
    const row = await h.db.campaign.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({ status: 'ACTIVE', statusBeforeSuspension: null, version });
    expect(
      await h.db.auditLog.count({ where: { entityId: id, entityType: 'campaign' } }),
    ).toBeGreaterThanOrEqual(9);
  });
});

describe('a trigger refusal reaching the error handler', () => {
  /** A one-route app with the real error handler, standing in for a write that skips a check. */
  function probe(write: (id: string) => Promise<unknown>) {
    const app = express();
    app.use(requestId);
    app.post('/probe/:id', async (req, res) => {
      await write(req.params.id);
      res.status(204).end();
    });
    app.use(
      errorHandler({
        env: loadServerEnv(h.envSource),
        db: h.db,
        logger: pino({ level: 'silent' }),
      }),
    );
    return (id: string) => request(app).post(`/probe/${id}`);
  }

  const campaignId = async (status: 'ACTIVE' | 'ARCHIVED') =>
    (await makeCampaign(h, owner, { status, ruleVersion: false })).id;

  it('maps a campaign refusal to 409 INVALID_CAMPAIGN_TRANSITION (model update and transaction)', async () => {
    const id = await campaignId('ACTIVE');
    for (const write of [
      (x: string) => h.db.campaign.update({ where: { id: x }, data: { status: 'DRAFT' } }),
      (x: string) =>
        h.db.$transaction((tx) =>
          tx.campaign.updateMany({
            where: { id: x, status: 'ACTIVE' },
            data: { status: 'DRAFT', version: { increment: 1 } },
          }),
        ),
    ]) {
      const res = await probe(write)(id);
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(res.body.error).toMatchObject({
        code: 'INVALID_CAMPAIGN_TRANSITION',
        details: { from: 'ACTIVE', to: 'DRAFT' },
      });
      expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
    }
    expect(await h.db.campaign.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'ACTIVE',
      version: 1,
    });
  });

  it('maps application and invitation refusals (raw SQL and model updates) to 409 CONFLICT', async () => {
    const campaign = await campaignId('ACTIVE');
    const app = await h.db.campaignApplication.create({
      data: { campaignId: campaign, creatorId: owner.userId, message: 'Hi', status: 'WITHDRAWN' },
    });
    const res = await probe(
      (x) =>
        h.db
          .$executeRaw`UPDATE campaign_applications SET status = 'ACCEPTED' WHERE id = ${x}::uuid`,
    )(app.id);
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'CONFLICT',
      details: { from: 'WITHDRAWN', to: 'ACCEPTED' },
    });

    const inv = await h.db.campaignInvitation.create({
      data: {
        campaignId: campaign,
        type: 'ASSIGNED',
        creatorId: owner.userId,
        tokenHash: 'e'.repeat(64),
        expiresAt: new Date(Date.now() + 86_400_000),
        status: 'REVOKED',
        createdById: owner.userId,
      },
    });
    const res2 = await probe((x) =>
      h.db.campaignInvitation.updateMany({ where: { id: x }, data: { status: 'ACCEPTED' } }),
    )(inv.id);
    expect(res2.status, JSON.stringify(res2.body)).toBe(409);
    expect(res2.body.error).toMatchObject({
      code: 'CONFLICT',
      details: { from: 'REVOKED', to: 'ACCEPTED' },
    });
    expect(
      (await h.db.campaignApplication.findUniqueOrThrow({ where: { id: app.id } })).status,
    ).toBe('WITHDRAWN');
    expect(
      (await h.db.campaignInvitation.findUniqueOrThrow({ where: { id: inv.id } })).status,
    ).toBe('REVOKED');
  });

  it('leaves other CHECK violations (SQLSTATE 23514 too) as 500 INTERNAL_ERROR', async () => {
    const id = await campaignId('ARCHIVED');
    const res = await probe((x) =>
      h.db.campaign.update({
        where: { id: x },
        data: { startsAt: new Date(Date.now() + 86_400_000), endsAt: new Date() },
      }),
    )(id);
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
  });
});
