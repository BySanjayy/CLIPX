/**
 * Phase 2 workstreams (f) + (g): notifications (MS §41), support tickets (MS §44, §10.4),
 * referral attribution and the leaderboard placeholder (MS §44). Acceptance criteria 4, 6,
 * 19, 21, 31, 32. Every assertion reads back real PostgreSQL rows.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NOTIFICATION_TYPES, notify, type NotifyInput } from './lib/notify';
import { storage } from './lib/capabilities';
import { PASSWORD, setupApi, type ApiHarness, type TestClient } from './test-helpers';

let h: ApiHarness;
let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

beforeAll(async () => {
  process.env.CLIPX_UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'clipx-support-'));
  h = await setupApi();
}, 180_000);
afterAll(async () => h?.close());

const send = (input: Omit<NotifyInput, 'title' | 'body'> & { title?: string; body?: string }) =>
  h.db.$transaction((tx) =>
    notify(tx, { title: 'Campaign paused', body: 'A campaign you joined was paused.', ...input }),
  );

const emailEvents = (userId: string, dedupeKey: string) =>
  h.db.outboxEvent.findMany({
    where: {
      topic: 'email.notification',
      aggregateId: userId,
      payload: { path: ['dedupeKey'], equals: dedupeKey },
    },
  });

/** A brand-owned campaign created directly in the database (other workstreams own the API). */
async function makeCampaign(
  status: 'ACTIVE' | 'DRAFT',
  visibility: 'PUBLIC' | 'PRIVATE' = 'PUBLIC',
) {
  const n = uniq();
  const owner = await h.db.user.create({
    data: { email: `owner-${n}@example.com`, displayName: 'Brand Owner' },
  });
  const org = await h.db.organization.create({
    data: { type: 'brand', name: 'Masala Box', slug: `masala-${n}`, createdById: owner.id },
  });
  return h.db.campaign.create({
    data: {
      organizationId: org.id,
      title: 'Summer clips',
      slug: `summer-${n}`,
      createdById: owner.id,
      status,
      visibility,
    },
  });
}

async function makeFile(ownerUserId: string, scanStatus: 'clean' | 'pending' | 'rejected') {
  const bytes = Buffer.from('%PDF-1.4 support attachment');
  const stored = await storage().put(bytes, 'support_attachment');
  return h.db.file.create({
    data: {
      ownerUserId,
      purpose: 'support_attachment',
      storageKey: stored.storageKey,
      originalName: 'evidence.pdf',
      contentType: 'application/pdf',
      sizeBytes: stored.sizeBytes,
      sha256: stored.sha256,
      scanStatus,
    },
  });
}

const key = () => `ticket-${uniq()}-key`;

async function openTicket(c: TestClient, body: object = {}) {
  const res = await c.post(
    '/api/v1/support/tickets',
    {
      category: 'TECHNICAL',
      subject: 'Cannot upload',
      body: 'The upload button spins forever.',
      ...body,
    },
    { 'Idempotency-Key': key() },
  );
  expect(res.status).toBe(201);
  return res.body.data as { id: string; version: number; status: string };
}

// ───────────── Notifications (MS §41, criterion 21) ─────────────

describe('welcome notification', () => {
  it('is created on email verification exactly once, even if a second link is used', async () => {
    const email = `welcome-${uniq()}@example.com`;
    const c = await h.client();
    await c
      .post('/api/v1/auth/register', {
        email,
        password: PASSWORD,
        displayName: 'Asha',
        acceptTerms: true,
      })
      .expect(202);
    await c.post('/api/v1/auth/login', { email, password: PASSWORD }).expect(200);
    await c.post('/api/v1/auth/email/verification/request').expect(202);
    const tokens = (
      await h.db.outboxEvent.findMany({
        where: {
          topic: 'email.verification_requested',
          payload: { path: ['email'], equals: email },
        },
        orderBy: { createdAt: 'asc' },
      })
    ).map((e) => (e.payload as { token: string }).token);
    expect(tokens).toHaveLength(2);
    const userId = await h.userId(email);
    expect(await h.db.notification.count({ where: { userId } })).toBe(0);

    await c.post('/api/v1/auth/email/verification/confirm', { token: tokens[0] }).expect(200);
    await c.post('/api/v1/auth/email/verification/confirm', { token: tokens[1] }).expect(200);

    const rows = await h.db.notification.findMany({ where: { userId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: 'welcome', dedupeKey: 'welcome', readAt: null });
    expect(await emailEvents(userId, 'welcome')).toHaveLength(1);
    const list = await c.get('/api/v1/notifications').expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0]).toMatchObject({ type: 'welcome', title: 'Welcome to CLIPX' });
  });
});

describe('notifications API', () => {
  let a: TestClient;
  let b: TestClient;
  let aId: string;

  beforeAll(async () => {
    const ea = `notif-a-${uniq()}@example.com`;
    a = await h.registerVerifiedUser(ea);
    b = await h.registerVerifiedUser(`notif-b-${uniq()}@example.com`);
    aId = await h.userId(ea);
    // Welcome (from verification) + three events, created in order.
    for (const k of ['n1', 'n2', 'n3']) {
      await send({
        userId: aId,
        type: 'campaign_paused',
        dedupeKey: `campaign_paused:${k}`,
        body: k,
      });
    }
  });

  it('lists my notifications newest first with a stable cursor', async () => {
    const p1 = await a.get('/api/v1/notifications?limit=2').expect(200);
    expect(p1.body.data.map((n: { body: string }) => n.body)).toEqual(['n3', 'n2']);
    expect(p1.body.meta.pagination).toMatchObject({ limit: 2 });
    const cursor = p1.body.meta.pagination.nextCursor as string;
    expect(cursor).toBeTruthy();
    const p2 = await a.get(`/api/v1/notifications?limit=2&cursor=${cursor}`).expect(200);
    expect(p2.body.data.map((n: { type: string }) => n.type)).toEqual([
      'campaign_paused',
      'welcome',
    ]);
    expect(p2.body.meta.pagination.nextCursor).toBeNull();
    await a.get('/api/v1/notifications?limit=0').expect(400);
    await a.get('/api/v1/notifications?cursor=not-a-uuid').expect(400);
    await a.get('/api/v1/notifications?bogus=1').expect(400);
  });

  it('counts unread correctly after read, read-all and delete', async () => {
    expect((await a.get('/api/v1/notifications/unread-count').expect(200)).body.data.count).toBe(4);
    const [newest] = (await a.get('/api/v1/notifications').expect(200)).body.data;
    const read = await a.post(`/api/v1/notifications/${newest.id}/read`).expect(200);
    expect(read.body.data.readAt).toBeTruthy();
    // Idempotent: reading again keeps the first readAt.
    const again = await a.post(`/api/v1/notifications/${newest.id}/read`).expect(200);
    expect(again.body.data.readAt).toBe(read.body.data.readAt);
    expect((await a.get('/api/v1/notifications/unread-count')).body.data.count).toBe(3);
    expect(
      (await a.get('/api/v1/notifications?unreadOnly=true')).body.data.map(
        (n: { id: string }) => n.id,
      ),
    ).not.toContain(newest.id);

    const all = await a.post('/api/v1/notifications/read-all').expect(200);
    expect(all.body.data.updated).toBe(3);
    expect((await a.get('/api/v1/notifications/unread-count')).body.data.count).toBe(0);
    expect(await h.db.notification.count({ where: { userId: aId, readAt: null } })).toBe(0);

    // Delete is soft: hidden from the list, row kept so the dedupe key still blocks replays.
    await send({ userId: aId, type: 'campaign_ending', dedupeKey: 'campaign_ending:x' });
    expect((await a.get('/api/v1/notifications/unread-count')).body.data.count).toBe(1);
    const target = (await a.get('/api/v1/notifications')).body.data[0];
    expect(target.type).toBe('campaign_ending');
    await a.del(`/api/v1/notifications/${target.id}`).expect(204);
    await a.del(`/api/v1/notifications/${target.id}`).expect(404);
    await a.post(`/api/v1/notifications/${target.id}/read`).expect(404);
    expect((await a.get('/api/v1/notifications/unread-count')).body.data.count).toBe(0);
    const ids = (await a.get('/api/v1/notifications')).body.data.map((n: { id: string }) => n.id);
    expect(ids).not.toContain(target.id);
    expect(
      (await h.db.notification.findUniqueOrThrow({ where: { id: target.id } })).deletedAt,
    ).not.toBeNull();
    await send({ userId: aId, type: 'campaign_ending', dedupeKey: 'campaign_ending:x' });
    expect((await a.get('/api/v1/notifications/unread-count')).body.data.count).toBe(0);
  });

  it("isolates users: another user's notification is a 404 and never listed", async () => {
    const mine = (await a.get('/api/v1/notifications')).body.data[0];
    await b.post(`/api/v1/notifications/${mine.id}/read`).expect(404);
    await b.del(`/api/v1/notifications/${mine.id}`).expect(404);
    await b.get(`/api/v1/notifications?cursor=${mine.id}`).expect(400);
    const theirs = (await b.get('/api/v1/notifications')).body.data;
    expect(theirs.map((n: { id: string }) => n.id)).not.toContain(mine.id);
    expect(theirs.every((n: { type: string }) => n.type === 'welcome')).toBe(true);
    expect(
      (await h.db.notification.findUniqueOrThrow({ where: { id: mine.id } })).deletedAt,
    ).toBeNull();
    await b.post('/api/v1/notifications/not-a-uuid/read').expect(404);
    const anon = await h.client();
    await anon.get('/api/v1/notifications').expect(401);
    await anon.get('/api/v1/notifications/unread-count').expect(401);
  });

  it('deduplicates: the same event twice is one row and one email', async () => {
    await send({ userId: aId, type: 'application_declined', dedupeKey: 'application:42:declined' });
    await send({ userId: aId, type: 'application_declined', dedupeKey: 'application:42:declined' });
    expect(
      await h.db.notification.count({
        where: { userId: aId, dedupeKey: 'application:42:declined' },
      }),
    ).toBe(1);
    expect(await emailEvents(aId, 'application:42:declined')).toHaveLength(1);
  });
});

describe('notification preferences', () => {
  let c: TestClient;
  let userId: string;
  beforeAll(async () => {
    const email = `prefs-${uniq()}@example.com`;
    c = await h.registerVerifiedUser(email);
    userId = await h.userId(email);
  });

  it('lists every notification type with effective defaults (all on)', async () => {
    const res = await c.get('/api/v1/notification-preferences').expect(200);
    expect(res.body.data.preferences.map((p: { type: string }) => p.type)).toEqual([
      ...NOTIFICATION_TYPES,
    ]);
    expect(
      res.body.data.preferences.every(
        (p: { inApp: boolean; email: boolean }) => p.inApp && p.email,
      ),
    ).toBe(true);
    expect(res.body.data.channels).toEqual({
      inApp: 'available',
      email: 'available',
      sms: 'feature_gated',
    });
  });

  it('persists changes and notify() honours them', async () => {
    const res = await c
      .patch('/api/v1/notification-preferences', {
        preferences: [
          { type: 'campaign_paused', inApp: false },
          { type: 'application_accepted', email: false },
        ],
      })
      .expect(200);
    const byType = Object.fromEntries(
      res.body.data.preferences.map((p: { type: string }) => [p.type, p]),
    ) as Record<string, { inApp: boolean; email: boolean }>;
    expect(byType.campaign_paused).toMatchObject({ inApp: false, email: true });
    expect(byType.application_accepted).toMatchObject({ inApp: true, email: false });
    expect(
      await h.db.notificationPreference.findUniqueOrThrow({
        where: { userId_type: { userId, type: 'campaign_paused' } },
      }),
    ).toMatchObject({ inApp: false, email: true });

    // In-app off: no visible notification (only a hidden dedupe row), email still queued once,
    // and a replay of the same event queues no second email.
    await send({ userId, type: 'campaign_paused', dedupeKey: 'campaign_paused:p1' });
    await send({ userId, type: 'campaign_paused', dedupeKey: 'campaign_paused:p1' });
    expect(
      await h.db.notification.count({
        where: { userId, dedupeKey: 'campaign_paused:p1', deletedAt: null },
      }),
    ).toBe(0);
    expect(await emailEvents(userId, 'campaign_paused:p1')).toHaveLength(1);
    // Email off: row created, no outbox email.
    await send({ userId, type: 'application_accepted', dedupeKey: 'application:7:accepted' });
    expect(
      await h.db.notification.count({ where: { userId, dedupeKey: 'application:7:accepted' } }),
    ).toBe(1);
    expect(await emailEvents(userId, 'application:7:accepted')).toHaveLength(0);

    // A partial update keeps the other channel's stored value.
    await c
      .patch('/api/v1/notification-preferences', {
        preferences: [{ type: 'campaign_paused', email: false }],
      })
      .expect(200);
    expect(
      await h.db.notificationPreference.findUniqueOrThrow({
        where: { userId_type: { userId, type: 'campaign_paused' } },
      }),
    ).toMatchObject({ inApp: false, email: false });
    expect(
      await h.db.auditLog.count({
        where: { action: 'notification_preferences.updated', entityId: userId },
      }),
    ).toBe(2);
  });

  it('rejects unknown types and duplicates', async () => {
    const bad = await c
      .patch('/api/v1/notification-preferences', {
        preferences: [{ type: 'payout_sent', email: false }],
      })
      .expect(400);
    expect(bad.body.error.details.fields['preferences.0.type']).toBeTruthy();
    await c
      .patch('/api/v1/notification-preferences', {
        preferences: [
          { type: 'welcome', email: false },
          { type: 'welcome', inApp: false },
        ],
      })
      .expect(400);
    await c
      .patch('/api/v1/notification-preferences', { preferences: [{ type: 'welcome' }] })
      .expect(400);
    await c.patch('/api/v1/notification-preferences', { preferences: [] }).expect(400);
  });

  it('answers FEATURE_DISABLED for SMS (gated channel, criterion 31) and stores nothing', async () => {
    for (const body of [
      { preferences: [{ type: 'welcome', sms: true }] },
      { preferences: [{ type: 'welcome', email: true, sms: false }] },
      { sms: true },
    ]) {
      const res = await c.patch('/api/v1/notification-preferences', body).expect(403);
      expect(res.body.error.code).toBe('FEATURE_DISABLED');
    }
    expect(
      await h.db.notificationPreference.findUnique({
        where: { userId_type: { userId, type: 'welcome' } },
      }),
    ).toBeNull();
  });
});

// ───────────── Support (MS §44, §10.4; criteria 6, 19, 32) ─────────────

describe('support tickets', () => {
  let a: TestClient;
  let b: TestClient;
  let staff: TestClient;
  let aId: string;
  let bId: string;
  let staffId: string;
  let staff2Id: string;

  beforeAll(async () => {
    const ea = `sup-a-${uniq()}@example.com`;
    const eb = `sup-b-${uniq()}@example.com`;
    const es = `sup-staff-${uniq()}@example.com`;
    const es2 = `sup-staff2-${uniq()}@example.com`;
    a = await h.registerVerifiedUser(ea);
    b = await h.registerVerifiedUser(eb);
    staff = await h.registerVerifiedUser(es);
    await h.registerVerifiedUser(es2);
    await h.grantPlatformRole(es, 'support_agent');
    // P-1 (PERMISSIONS_MATRIX §4.2): platform admins no longer work the support queue, so the
    // second staff member (an assignee) is a support agent too.
    await h.grantPlatformRole(es2, 'support_agent');
    aId = await h.userId(ea);
    bId = await h.userId(eb);
    staffId = await h.userId(es);
    staff2Id = await h.userId(es2);
  });

  it('requires a verified email and an Idempotency-Key, and replays safely', async () => {
    const email = `sup-unverified-${uniq()}@example.com`;
    const u = await h.client();
    await u
      .post('/api/v1/auth/register', {
        email,
        password: PASSWORD,
        displayName: 'U',
        acceptTerms: true,
      })
      .expect(202);
    await u.post('/api/v1/auth/login', { email, password: PASSWORD }).expect(200);
    const unverified = await u.post(
      '/api/v1/support/tickets',
      { category: 'ACCOUNT', subject: 'Help me', body: 'x' },
      { 'Idempotency-Key': key() },
    );
    expect(unverified.status).toBe(403);
    expect(unverified.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    const body = { category: 'ACCOUNT', subject: 'Change my email', body: 'I need a new address.' };
    await a.post('/api/v1/support/tickets', body).expect(400);
    const k = key();
    const first = await a
      .post('/api/v1/support/tickets', body, { 'Idempotency-Key': k })
      .expect(201);
    const replay = await a
      .post('/api/v1/support/tickets', body, { 'Idempotency-Key': k })
      .expect(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.data.id).toBe(first.body.data.id);
    const conflict = await a
      .post(
        '/api/v1/support/tickets',
        { ...body, subject: 'Something else' },
        { 'Idempotency-Key': k },
      )
      .expect(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(
      await h.db.supportTicket.count({ where: { requesterId: aId, subject: 'Change my email' } }),
    ).toBe(1);
    const stored = await h.db.supportTicket.findUniqueOrThrow({
      where: { id: first.body.data.id },
      include: { messages: true },
    });
    expect(stored).toMatchObject({ status: 'OPEN', category: 'ACCOUNT', version: 1 });
    expect(stored.messages).toHaveLength(1);
    expect(stored.messages[0]).toMatchObject({
      authorId: aId,
      isInternal: false,
      body: 'I need a new address.',
    });
    expect(first.body.data.messages[0]).toMatchObject({
      authorRole: 'requester',
      body: 'I need a new address.',
    });
  });

  it('REPORT_CAMPAIGN needs a campaign the requester can see (MS §10.4)', async () => {
    const noCampaign = await a
      .post(
        '/api/v1/support/tickets',
        { category: 'REPORT_CAMPAIGN', subject: 'Misleading campaign', body: 'Fake brand' },
        { 'Idempotency-Key': key() },
      )
      .expect(400);
    expect(noCampaign.body.error.details.fields.campaignId).toBeTruthy();

    const hidden = await makeCampaign('DRAFT');
    await a
      .post(
        '/api/v1/support/tickets',
        {
          category: 'REPORT_CAMPAIGN',
          subject: 'Misleading campaign',
          body: 'Fake brand',
          campaignId: hidden.id,
        },
        { 'Idempotency-Key': key() },
      )
      .expect(404);
    const privateOne = await makeCampaign('ACTIVE', 'PRIVATE');
    await a
      .post(
        '/api/v1/support/tickets',
        { category: 'CAMPAIGN', subject: 'Question', body: 'Hi', campaignId: privateOne.id },
        { 'Idempotency-Key': key() },
      )
      .expect(404);

    const visible = await makeCampaign('ACTIVE');
    const ok = await a
      .post(
        '/api/v1/support/tickets',
        {
          category: 'REPORT_CAMPAIGN',
          subject: 'Misleading campaign',
          body: 'Fake brand',
          campaignId: visible.id,
        },
        { 'Idempotency-Key': key() },
      )
      .expect(201);
    expect(ok.body.data).toMatchObject({
      category: 'REPORT_CAMPAIGN',
      campaignId: visible.id,
      status: 'OPEN',
    });
    // The report is not attributed to the reported brand's organization.
    const row = await h.db.supportTicket.findUniqueOrThrow({ where: { id: ok.body.data.id } });
    expect(row.organizationId).not.toBe(visible.organizationId);
  });

  it('accepts only the requester’s own scan-clean attachments (D-025)', async () => {
    const pending = await makeFile(aId, 'pending');
    const rejected = await makeFile(aId, 'rejected');
    const foreign = await makeFile(bId, 'clean');
    const clean = await makeFile(aId, 'clean');
    for (const f of [pending, rejected]) {
      const res = await a
        .post(
          '/api/v1/support/tickets',
          {
            category: 'COPYRIGHT',
            subject: 'My video was copied',
            body: 'See attached',
            attachmentFileId: f.id,
          },
          { 'Idempotency-Key': key() },
        )
        .expect(422);
      expect(res.body.error.code).toBe('UPLOAD_REJECTED');
    }
    const notMine = await a
      .post(
        '/api/v1/support/tickets',
        {
          category: 'COPYRIGHT',
          subject: 'My video was copied',
          body: 'See attached',
          attachmentFileId: foreign.id,
        },
        { 'Idempotency-Key': key() },
      )
      .expect(400);
    expect(notMine.body.error.details.fields.attachmentFileId).toBeTruthy();
    const ok = await a
      .post(
        '/api/v1/support/tickets',
        {
          category: 'COPYRIGHT',
          subject: 'My video was copied',
          body: 'See attached',
          attachmentFileId: clean.id,
        },
        { 'Idempotency-Key': key() },
      )
      .expect(201);
    const msg = ok.body.data.messages[0];
    expect(msg.attachment).toMatchObject({
      id: clean.id,
      name: 'evidence.pdf',
      scanStatus: 'clean',
    });
    const dl = await a
      .get(`/api/v1/support/tickets/${ok.body.data.id}/messages/${msg.id}/attachment`)
      .expect(200);
    expect(dl.headers['content-type']).toContain('application/pdf');
    // Staff can open the requester's attachment; the download is audited.
    await staff
      .get(`/api/v1/admin/support/tickets/${ok.body.data.id}/messages/${msg.id}/attachment`)
      .expect(200);
    expect(
      await h.db.auditLog.count({
        where: {
          action: 'support_ticket.attachment_downloaded_by_staff',
          entityId: ok.body.data.id,
        },
      }),
    ).toBe(1);
    // Another user cannot reach it through the ticket.
    await b
      .get(`/api/v1/support/tickets/${ok.body.data.id}/messages/${msg.id}/attachment`)
      .expect(404);
  });

  it('serves attachment downloads as private, non-cacheable attachments (criteria 27, 32)', async () => {
    const email = `sup-dl-${uniq()}@example.com`;
    const c = await h.registerVerifiedUser(email);
    const file = await makeFile(await h.userId(email), 'clean');
    const t = await openTicket(c, { category: 'COPYRIGHT', attachmentFileId: file.id });
    const row = await h.db.supportMessage.findFirstOrThrow({
      where: { ticketId: t.id, attachmentFileId: file.id },
    });
    for (const [who, url] of [
      [c, `/api/v1/support/tickets/${t.id}/messages/${row.id}/attachment`],
      [staff, `/api/v1/admin/support/tickets/${t.id}/messages/${row.id}/attachment`],
    ] as const) {
      const dl = await who.get(url).expect(200);
      expect(dl.headers['cache-control'], url).toBe('private, no-store');
      expect(dl.headers['content-disposition'], url).toMatch(/^attachment; filename=/);
      expect(dl.headers['x-content-type-options'], url).toBe('nosniff');
    }
  });

  it("hides other users' tickets (404) and never lists them", async () => {
    const t = await openTicket(a, { subject: 'Private matter' });
    await b.get(`/api/v1/support/tickets/${t.id}`).expect(404);
    await b.post(`/api/v1/support/tickets/${t.id}/messages`, { body: 'hijack' }).expect(404);
    await b.post(`/api/v1/support/tickets/${t.id}/close`).expect(404);
    await b.get('/api/v1/support/tickets/not-a-uuid').expect(404);
    await b.get(`/api/v1/support/tickets?cursor=${t.id}`).expect(400);
    const list = await b.get('/api/v1/support/tickets').expect(200);
    expect(list.body.data.map((x: { id: string }) => x.id)).not.toContain(t.id);
    const mine = await a.get('/api/v1/support/tickets?limit=100').expect(200);
    expect(mine.body.data.map((x: { id: string }) => x.id)).toContain(t.id);
    expect(await h.db.supportMessage.count({ where: { ticketId: t.id } })).toBe(1);
  });

  it('keeps internal notes from the requester; public staff replies notify, notes do not', async () => {
    const t = await openTicket(a, { subject: 'Payment question' });
    const note = 'INTERNAL: requester looks like a repeat abuser, check history';
    const n = await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/messages`, { body: note, isInternal: true })
      .expect(201);
    expect(
      n.body.data.messages.some(
        (m: { isInternal: boolean; body: string }) => m.isInternal && m.body === note,
      ),
    ).toBe(true);
    expect(
      await h.db.notification.count({ where: { userId: aId, type: 'support_ticket_update' } }),
    ).toBe(0);
    expect(
      await h.db.outboxEvent.count({
        where: {
          topic: 'email.notification',
          aggregateId: aId,
          payload: { path: ['type'], equals: 'support_ticket_update' },
        },
      }),
    ).toBe(0);

    const reply = 'Thanks, we are looking into it.';
    const r = await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/messages`, { body: reply })
      .expect(201);
    const staffMsg = r.body.data.messages.find((m: { body: string }) => m.body === reply);
    const notes = await h.db.notification.findMany({
      where: { userId: aId, type: 'support_ticket_update' },
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      dedupeKey: `support_ticket:${t.id}:message:${staffMsg.id}`,
      data: { ticketId: t.id },
    });
    expect(notes[0]!.body).not.toContain(reply); // the reply itself stays in the app
    expect(await emailEvents(aId, `support_ticket:${t.id}:message:${staffMsg.id}`)).toHaveLength(1);

    const view = await a.get(`/api/v1/support/tickets/${t.id}`).expect(200);
    const raw = JSON.stringify(view.body);
    expect(raw).not.toContain(note);
    expect(raw).not.toContain('isInternal');
    expect(raw).not.toContain(staffId); // staff identities are not exposed to requesters
    expect(
      view.body.data.messages.map((m: { authorRole: string; body: string }) => [
        m.authorRole,
        m.body,
      ]),
    ).toEqual([
      ['requester', 'The upload button spins forever.'],
      ['staff', reply],
    ]);
    expect(JSON.stringify((await a.get('/api/v1/support/tickets?limit=100')).body)).not.toContain(
      note,
    );
    // The note's id is not usable through the requester's attachment route either.
    const noteRow = await h.db.supportMessage.findFirstOrThrow({
      where: { ticketId: t.id, isInternal: true },
    });
    await a.get(`/api/v1/support/tickets/${t.id}/messages/${noteRow.id}/attachment`).expect(404);

    // Staff detail: internal note + resolution history; message bodies never enter the audit log.
    const detail = await staff.get(`/api/v1/admin/support/tickets/${t.id}`).expect(200);
    expect(detail.body.data.messages).toHaveLength(3);
    expect(detail.body.data.requester).toMatchObject({ id: aId, emailMasked: true });
    expect(detail.body.data.requester.email).toMatch(/^s\*\*\*@example\.com$/);
    expect(detail.body.data.history.map((x: { action: string }) => x.action)).toEqual([
      'support_ticket.created',
      'support_ticket.internal_note_added',
      'support_ticket.staff_replied',
    ]);
    const audits = await h.db.auditLog.findMany({
      where: { entityType: 'support_ticket', entityId: t.id },
    });
    expect(audits.map((x) => x.action)).toContain('support_ticket.viewed_by_staff');
    const auditJson = JSON.stringify(audits);
    expect(auditJson).not.toContain(note);
    expect(auditJson).not.toContain(reply);
    expect(auditJson).not.toContain('The upload button spins forever.');
  });

  it('changes status with expectedVersion, notifies the requester and follows the transitions', async () => {
    const t = await openTicket(a, { subject: 'Status flow' });
    const r1 = await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/status`, {
        status: 'PENDING_USER',
        expectedVersion: 1,
        reason: 'Triage',
      })
      .expect(200);
    expect(r1.body.data).toMatchObject({ status: 'PENDING_USER', version: 2 });
    const stale = await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/status`, {
        status: 'RESOLVED',
        expectedVersion: 1,
        reason: 'Triage',
      })
      .expect(409);
    expect(stale.body.error).toMatchObject({ code: 'CONFLICT', details: { currentVersion: 2 } });
    expect(
      await h.db.notification.count({
        where: { userId: aId, dedupeKey: `support_ticket:${t.id}:status:v2` },
      }),
    ).toBe(1);

    // Requester reply reopens a waiting ticket and bumps the version.
    const rep = await a
      .post(`/api/v1/support/tickets/${t.id}/messages`, { body: 'Here are the details' })
      .expect(201);
    expect(rep.body.data).toMatchObject({ status: 'OPEN', version: 3 });
    await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/status`, {
        status: 'ESCALATED',
        expectedVersion: 3,
        reason: 'Triage',
      })
      .expect(200);
    // An escalation is not undone by the requester replying.
    const rep2 = await a
      .post(`/api/v1/support/tickets/${t.id}/messages`, { body: 'Any update?' })
      .expect(201);
    expect(rep2.body.data).toMatchObject({ status: 'ESCALATED', version: 5 });
    const resolved = await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/status`, {
        status: 'RESOLVED',
        expectedVersion: 5,
        reason: 'Triage',
      })
      .expect(200);
    expect(resolved.body.data.resolvedAt).toBeTruthy();
    await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/status`, {
        status: 'CLOSED',
        expectedVersion: 6,
        reason: 'Triage',
      })
      .expect(200);
    // CLOSED is terminal for staff and requester.
    const reopen = await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/status`, {
        status: 'RESOLVED',
        expectedVersion: 7,
        reason: 'Triage',
      })
      .expect(409);
    expect(reopen.body.error.details).toMatchObject({ from: 'CLOSED', to: 'RESOLVED' });
    await a
      .post(`/api/v1/support/tickets/${t.id}/messages`, { body: 'one more thing' })
      .expect(409);
    await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/messages`, { body: 'public' })
      .expect(409);
    await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/messages`, {
        body: 'closing note',
        isInternal: true,
      })
      .expect(201);
    await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/status`, {
        status: 'OPEN',
        expectedVersion: 7,
        reason: 'Triage',
      })
      .expect(400);

    const row = await h.db.supportTicket.findUniqueOrThrow({ where: { id: t.id } });
    expect(row).toMatchObject({ status: 'CLOSED', version: 7 });
    const statusAudits = await h.db.auditLog.findMany({
      where: { entityId: t.id, action: 'support_ticket.status_changed' },
      orderBy: { createdAt: 'asc' },
    });
    expect(statusAudits.map((x) => x.metadata)).toEqual([
      { from: 'OPEN', to: 'PENDING_USER', reason: 'Triage' },
      { from: 'OPEN', to: 'ESCALATED', reason: 'Triage' },
      { from: 'ESCALATED', to: 'RESOLVED', reason: 'Triage' },
      { from: 'RESOLVED', to: 'CLOSED', reason: 'Triage' },
    ]);
    expect(statusAudits.every((x) => x.actorUserId === staffId && x.actorType === 'admin')).toBe(
      true,
    );
    expect(
      await h.db.notification.count({
        where: {
          userId: aId,
          type: 'support_ticket_update',
          dedupeKey: { startsWith: `support_ticket:${t.id}:status:` },
        },
      }),
    ).toBe(4);
  });

  it('lets the requester close their own ticket (idempotent)', async () => {
    const t = await openTicket(a, { subject: 'Never mind' });
    const c1 = await a.post(`/api/v1/support/tickets/${t.id}/close`).expect(200);
    expect(c1.body.data).toMatchObject({ status: 'CLOSED', version: 2 });
    const c2 = await a.post(`/api/v1/support/tickets/${t.id}/close`).expect(200);
    expect(c2.body.data.version).toBe(2);
    expect(
      await h.db.auditLog.count({
        where: { entityId: t.id, action: 'support_ticket.closed_by_requester' },
      }),
    ).toBe(1);
  });

  it('assigns only to support staff and filters the queue', async () => {
    const t = await openTicket(b, { subject: 'Assign me', category: 'OTHER' });
    const notStaff = await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/assign`, {
        assigneeUserId: aId,
        reason: 'Triage',
      })
      .expect(400);
    expect(notStaff.body.error.details.fields.assigneeUserId).toBeTruthy();
    const ok = await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/assign`, {
        assigneeUserId: staff2Id,
        reason: 'Triage',
      })
      .expect(200);
    expect(ok.body.data.assignee).toMatchObject({ id: staff2Id });
    expect((await h.db.supportTicket.findUniqueOrThrow({ where: { id: t.id } })).assigneeId).toBe(
      staff2Id,
    );
    const q = await staff
      .get(`/api/v1/admin/support/tickets?assignee=${staff2Id}&category=OTHER`)
      .expect(200);
    expect(q.body.data.map((x: { id: string }) => x.id)).toEqual([t.id]);
    const unassigned = await staff
      .get('/api/v1/admin/support/tickets?assignee=unassigned&limit=100')
      .expect(200);
    expect(unassigned.body.data.map((x: { id: string }) => x.id)).not.toContain(t.id);
    const open = await staff
      .get('/api/v1/admin/support/tickets?status=CLOSED&limit=100')
      .expect(200);
    expect(open.body.data.every((x: { status: string }) => x.status === 'CLOSED')).toBe(true);
    // Cursor paging over the whole queue visits every ticket once.
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: {
        body: { data: { id: string }[]; meta: { pagination: { nextCursor: string | null } } };
      } = await staff
        .get(`/api/v1/admin/support/tickets?limit=3${cursor ? `&cursor=${cursor}` : ''}`)
        .expect(200);
      seen.push(...page.body.data.map((x) => x.id));
      cursor = page.body.meta.pagination.nextCursor;
    } while (cursor);
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.length).toBe(await h.db.supportTicket.count());
    const unassign = await staff
      .post(`/api/v1/admin/support/tickets/${t.id}/assign`, {
        assigneeUserId: null,
        reason: 'Triage',
      })
      .expect(200);
    expect(unassign.body.data.assignee).toBeNull();
    expect(
      await h.db.auditLog.count({ where: { entityId: t.id, action: 'support_ticket.assigned' } }),
    ).toBe(2);
  });

  it('refuses admin routes to non-staff (403) and anonymous callers (401); unknown ids are 404', async () => {
    const t = await openTicket(a, { subject: 'Admin guard' });
    for (const [method, url, body] of [
      ['get', '/api/v1/admin/support/tickets', undefined],
      ['get', `/api/v1/admin/support/tickets/${t.id}`, undefined],
      ['post', `/api/v1/admin/support/tickets/${t.id}/messages`, { body: 'x' }],
      [
        'post',
        `/api/v1/admin/support/tickets/${t.id}/status`,
        { status: 'RESOLVED', expectedVersion: 1, reason: 'Triage' },
      ],
      [
        'post',
        `/api/v1/admin/support/tickets/${t.id}/assign`,
        { assigneeUserId: aId, reason: 'Triage' },
      ],
    ] as const) {
      const res = method === 'get' ? await a.get(url) : await a.post(url, body);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('PERMISSION_DENIED');
    }
    const anon = await h.client();
    await anon.get('/api/v1/admin/support/tickets').expect(401);
    await anon.get('/api/v1/support/tickets').expect(401);
    await staff
      .get('/api/v1/admin/support/tickets/00000000-0000-4000-8000-000000000000')
      .expect(404);
    await staff.get('/api/v1/admin/support/tickets/nope').expect(404);
    expect(await h.db.supportMessage.count({ where: { ticketId: t.id } })).toBe(1);
  });

  it('caps ticket creation at 10 per hour per user', async () => {
    const email = `sup-flood-${uniq()}@example.com`;
    const c = await h.registerVerifiedUser(email);
    for (let i = 0; i < 10; i++) await openTicket(c, { subject: `Flood ${i}` });
    const res = await c.post(
      '/api/v1/support/tickets',
      { category: 'OTHER', subject: 'Flood 11', body: 'x' },
      { 'Idempotency-Key': key() },
    );
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(await h.db.supportTicket.count({ where: { requesterId: await h.userId(email) } })).toBe(
      10,
    );
  });
});

// ───────────── Referrals (MS §44; rewards gated, criterion 31) ─────────────

describe('referrals', () => {
  let a: TestClient;
  let b: TestClient;
  let c: TestClient;
  let aId: string;
  let bEmail: string;
  let bId: string;

  beforeAll(async () => {
    const ea = `ref-a-${uniq()}@example.com`;
    bEmail = `ref-b-${uniq()}@example.com`;
    a = await h.registerVerifiedUser(ea);
    b = await h.registerVerifiedUser(bEmail);
    c = await h.registerVerifiedUser(`ref-c-${uniq()}@example.com`);
    aId = await h.userId(ea);
    bId = await h.userId(bEmail);
  });

  it('creates one code per user lazily, with a share link and gated rewards', async () => {
    expect(await h.db.referralCode.count({ where: { userId: aId } })).toBe(0);
    const res = await a.get('/api/v1/referrals/me').expect(200);
    const { code } = res.body.data;
    expect(code).toMatch(/^[A-Z0-9]{8}$/);
    expect(res.body.data).toEqual({
      code,
      shareLink: `http://localhost:3000/register?ref=${code}`,
      attributedCount: 0,
      rewards: { status: 'feature_gated', flag: 'referrals.rewards' },
    });
    expect((await a.get('/api/v1/referrals/me')).body.data.code).toBe(code);
    expect(await h.db.referralCode.count({ where: { userId: aId } })).toBe(1);
    const rewards = await a.get('/api/v1/referrals/me/rewards').expect(403);
    expect(rewards.body.error.code).toBe('FEATURE_DISABLED');
    await (await h.client()).get('/api/v1/referrals/me').expect(401);
  });

  it('attributes a new account once (idempotent) and exposes counts and dates only', async () => {
    const { code } = (await a.get('/api/v1/referrals/me')).body.data;
    const first = await b.post('/api/v1/referrals/claim', { code: code.toLowerCase() }).expect(201);
    expect(first.body.data).toMatchObject({ code, replayed: false });
    const again = await b.post('/api/v1/referrals/claim', { code }).expect(200);
    expect(again.body.data.replayed).toBe(true);
    expect(await h.db.referralAttribution.count({ where: { referredUserId: bId } })).toBe(1);

    const me = await a.get('/api/v1/referrals/me').expect(200);
    expect(me.body.data.attributedCount).toBe(1);
    const atts = await a.get('/api/v1/referrals/me/attributions').expect(200);
    expect(atts.body.data.count).toBe(1);
    expect(atts.body.data.attributions).toHaveLength(1);
    expect(Object.keys(atts.body.data.attributions[0])).toEqual(['attributedAt']);
    const raw = JSON.stringify(atts.body);
    expect(raw).not.toContain(bId);
    expect(raw).not.toContain(bEmail);
    expect(
      await h.db.auditLog.count({ where: { action: 'referral.attributed', actorUserId: bId } }),
    ).toBe(1);

    // A second, different code is refused.
    const cCode = (await c.get('/api/v1/referrals/me')).body.data.code;
    const other = await b.post('/api/v1/referrals/claim', { code: cCode }).expect(409);
    expect(other.body.error.details.reason).toBe('already_attributed');
  });

  it('refuses own codes, unknown codes, referral loops and claims after 7 days', async () => {
    const { code: aCode } = (await a.get('/api/v1/referrals/me')).body.data;
    const own = await a.post('/api/v1/referrals/claim', { code: aCode }).expect(400);
    expect(own.body.error.details.reason).toBe('own_code');
    await c.post('/api/v1/referrals/claim', { code: 'ZZZZZZZZ' }).expect(404);
    await c.post('/api/v1/referrals/claim', { code: 'bad code!' }).expect(400);

    // b was referred by a, so a cannot now claim b's code.
    const { code: bCode } = (await b.get('/api/v1/referrals/me')).body.data;
    const loop = await a.post('/api/v1/referrals/claim', { code: bCode }).expect(409);
    expect(loop.body.error.details.reason).toBe('circular');

    const lateEmail = `ref-late-${uniq()}@example.com`;
    const late = await h.registerVerifiedUser(lateEmail);
    await h.db.user.update({
      where: { email: lateEmail },
      data: { createdAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000) },
    });
    const tooLate = await late.post('/api/v1/referrals/claim', { code: aCode }).expect(409);
    expect(tooLate.body.error.details.reason).toBe('claim_window_expired');
    expect(
      await h.db.referralAttribution.count({
        where: { referredUserId: await h.userId(lateEmail) },
      }),
    ).toBe(0);
    expect((await a.get('/api/v1/referrals/me')).body.data.attributedCount).toBe(1);
  });
});

// ───────────── Leaderboard (MS §44; no invented rankings) ─────────────

describe('leaderboard', () => {
  it('is public, unavailable, lists nobody and reports the real opt-in count', async () => {
    const anon = await h.client();
    const before = await anon.get('/api/v1/leaderboard').expect(200);
    expect(before.body.data).toMatchObject({
      status: 'unavailable',
      optedInCreators: 0,
      entries: [],
    });
    expect(before.body.data.reason).toMatch(/Phase 3/);

    const e1 = `lb-1-${uniq()}@example.com`;
    const e2 = `lb-2-${uniq()}@example.com`;
    await h.registerVerifiedUser(e1);
    await h.registerVerifiedUser(e2);
    for (const e of [e1, e2]) {
      await h.db.creatorProfile.update({
        where: { userId: await h.userId(e) },
        data: { leaderboardOptIn: true },
      });
    }
    const after = await anon.get('/api/v1/leaderboard').expect(200);
    expect(after.body.data.optedInCreators).toBe(
      await h.db.creatorProfile.count({ where: { leaderboardOptIn: true } }),
    );
    expect(after.body.data.optedInCreators).toBe(2);
    expect(after.body.data.entries).toEqual([]);
  });
});
