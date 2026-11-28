import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type PrismaClient } from '@clipx/database';
import { startTestDatabase, type TestDatabase } from '@clipx/database/testing';
import { renderEmail, safeText, type EmailMessage, type EmailTransport } from './email';
import { HANDLED_TOPICS, relayOnce } from './relay';

let tdb: TestDatabase;
let db: PrismaClient;
const opts = {
  workerId: 'test-notifications',
  batchSize: 10,
  maxAttempts: 2,
  leaseMs: 60_000,
  webOrigin: 'http://localhost:3000',
};

beforeAll(async () => {
  tdb = await startTestDatabase();
  db = createPrismaClient(tdb.url);
}, 180_000);
afterAll(async () => {
  await db?.$disconnect();
  await tdb?.stop();
});

const memory = (): EmailTransport & { sent: EmailMessage[] } => {
  const sent: EmailMessage[] = [];
  return { sent, send: async (m) => void sent.push(m) };
};

describe('email.notification relay (MS §41)', () => {
  it('is a handled topic', () => {
    expect(HANDLED_TOPICS).toContain('email.notification');
  });

  it("sends the notification to the user's address looked up by the aggregate id, once", async () => {
    const user = await db.user.create({
      data: { email: 'notify-me@example.com', displayName: 'Asha' },
    });
    const ev = await db.outboxEvent.create({
      data: {
        topic: 'email.notification',
        aggregateType: 'user',
        aggregateId: user.id,
        payload: {
          type: 'support_ticket_update',
          title: 'Support replied to your ticket',
          body: 'There is a new reply on your support ticket "Payout pending - verify at evil.example".',
          dedupeKey: 'support_ticket:1:message:1',
        },
      },
    });
    const t = memory();
    expect(await relayOnce(db, t, opts)).toEqual({ done: 1, failed: 0 });
    expect(t.sent).toHaveLength(1);
    const msg = t.sent[0]!;
    expect(msg.to).toBe('notify-me@example.com');
    expect(msg.subject).toBe('Support replied to your ticket');
    // User-controlled text inside the body is defanged; the rest of the sentence survives.
    expect(msg.text).toContain('There is a new reply on your support ticket');
    expect(msg.text).not.toContain('evil.example');
    expect(msg.text).toContain('[link removed]');
    expect(msg.text).toContain('http://localhost:3000/login');
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } })).status).toBe('done');
    expect(await relayOnce(db, t, opts)).toEqual({ done: 0, failed: 0 });
    expect(t.sent).toHaveLength(1);
  });

  it('marks the event done without sending when the user no longer exists', async () => {
    const ev = await db.outboxEvent.create({
      data: {
        topic: 'email.notification',
        aggregateType: 'user',
        aggregateId: '00000000-0000-4000-8000-000000000000',
        payload: { type: 'welcome', title: 'Welcome', body: 'Hello' },
      },
    });
    const t = memory();
    await relayOnce(db, t, opts);
    expect(t.sent).toHaveLength(0);
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { id: ev.id } })).status).toBe('done');
  });
});

describe('notification email rendering', () => {
  it('uses a generic subject when the title is URL-like and strips control characters', () => {
    const msg = renderEmail(
      'email.notification',
      { type: 'campaign_paused', title: 'Claim now at www.evil.example', body: 'Line\r\nBreak' },
      'http://w',
      'x@y.in',
    );
    expect(msg).toMatchObject({ to: 'x@y.in', subject: 'You have a new CLIPX notification' });
    expect(msg!.text.startsWith('Line Break')).toBe(true);
    expect(msg!.text).not.toContain('evil');
  });

  it('links campaign invitations to the creator invitations page; other types keep /login (R-1)', () => {
    const invite = renderEmail(
      'email.notification',
      {
        type: 'campaign_invitation',
        title: 'You are invited to a private campaign',
        body: 'You were invited to join "Masala Box".',
        dedupeKey: 'campaign_invitation:1',
      },
      'https://app.clipx.test',
      'x@y.in',
    );
    expect(invite!.text).toContain('https://app.clipx.test/creator/invitations');
    expect(invite!.text).not.toContain('/login');
    for (const type of ['campaign_paused', 'campaign_ending', 'support_ticket_update', undefined]) {
      const msg = renderEmail(
        'email.notification',
        { ...(type ? { type } : {}), title: 'Hello', body: 'There' },
        'https://app.clipx.test',
        'x@y.in',
      );
      expect(msg!.text, String(type)).toContain('https://app.clipx.test/login');
      expect(msg!.text).not.toContain('/creator/invitations');
    }
  });

  it('renders nothing for an empty notification or a missing recipient', () => {
    expect(
      renderEmail('email.notification', { title: '', body: '' }, 'http://w', 'x@y.in'),
    ).toBeNull();
    expect(
      renderEmail('email.notification', { title: 'Hi', body: 'There' }, 'http://w'),
    ).toBeNull();
  });

  it.each([
    ['Masala Box India campaign was paused.', 'Masala Box India campaign was paused.'],
    ['Visit https://x.y/now please', 'Visit [link removed] please'],
    ['Mail support@corp.in today', 'Mail [link removed] today'],
    ['See evil.example.', 'See [link removed]'],
    ['Budget 1.5 lakh at 10.30am', 'Budget 1.5 lakh at 10.30am'],
    ['//cdn.x', '[link removed]'],
  ])('safeText(%j) -> %j', (input, expected) => {
    expect(safeText(input, 1000)).toBe(expected);
  });
});
