/**
 * P-7 (D-037): the database re-checks the allowed (from, to) status pairs of the three Phase 2
 * machines with documented transition tables (MS §16, §29; STATE_MACHINES §0, §1, §2, §7a).
 * Real PostgreSQL. Each pair is attempted with a raw UPDATE inside a transaction that is rolled
 * back (one savepoint per attempt), so the database must accept exactly the documented pairs;
 * the only refusal allowed is the trigger's own (SQLSTATE 23514 with its message).
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  APPLICATION_STATUSES,
  CAMPAIGN_INVITATION_STATUSES,
  CAMPAIGN_INVITATION_TYPES,
  CAMPAIGN_STATUSES,
  CAMPAIGN_TRANSITIONS,
  SUSPENDABLE_STATUSES,
  type CampaignStatus,
} from '@clipx/contracts';
import { startTestDatabase, type TestDatabase } from './testing';

let tdb: TestDatabase;
/** Runs the rolled-back attempts and observes lock waits in the race tests. */
let sql: pg.Client;
let userId: string;
let orgId: string;

async function connect(): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: tdb.url });
  await c.connect();
  return c;
}

beforeAll(async () => {
  tdb = await startTestDatabase();
  sql = await connect();
  userId = (
    await sql.query<{ id: string }>(
      `INSERT INTO users (id, email, display_name, password_hash, updated_at)
       VALUES (gen_random_uuid(), 'p7@example.com', 'P7', 'x', now()) RETURNING id`,
    )
  ).rows[0]!.id;
  orgId = (
    await sql.query<{ id: string }>(
      `INSERT INTO organizations (id, type, name, slug, created_by_id, updated_at)
       VALUES (gen_random_uuid(), 'brand', 'P7 Org', 'p7-org', $1, now()) RETURNING id`,
      [userId],
    )
  ).rows[0]!.id;
}, 120_000);

afterAll(async () => {
  await sql?.end();
  await tdb?.stop();
});

let n = 0;

async function insertCampaign(
  c: pg.Client,
  status: CampaignStatus,
  statusBeforeSuspension: CampaignStatus | null = null,
): Promise<string> {
  const r = await c.query<{ id: string }>(
    `INSERT INTO campaigns (id, organization_id, title, slug, status, status_before_suspension,
       created_by_id, updated_at)
     VALUES (gen_random_uuid(), $1, 'P7 campaign', $2, $3, $4, $5, now()) RETURNING id`,
    [orgId, `p7-campaign-${++n}`, status, statusBeforeSuspension, userId],
  );
  return r.rows[0]!.id;
}

/** Each application gets its own campaign, so the one-PENDING-per-creator index never interferes. */
async function insertApplication(c: pg.Client, status: string): Promise<string> {
  const campaignId = await insertCampaign(c, 'ACTIVE');
  const r = await c.query<{ id: string }>(
    `INSERT INTO campaign_applications (id, campaign_id, creator_id, message, status, updated_at)
     VALUES (gen_random_uuid(), $1, $2, 'Hello', $3, now()) RETURNING id`,
    [campaignId, userId, status],
  );
  return r.rows[0]!.id;
}

async function insertInvitation(c: pg.Client, type: string, status: string): Promise<string> {
  const campaignId = await insertCampaign(c, 'ACTIVE');
  const r = await c.query<{ id: string }>(
    `INSERT INTO campaign_invitations (id, campaign_id, type, creator_id, token_hash, expires_at,
       status, created_by_id)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, now() + interval '7 days', $5, $6) RETURNING id`,
    [
      campaignId,
      type,
      type === 'ASSIGNED' ? userId : null,
      String(++n).padStart(64, '0'),
      status,
      userId,
    ],
  );
  return r.rows[0]!.id;
}

/** null when the statement succeeded on exactly one row, otherwise `<SQLSTATE>: <message>`. */
async function tryOn(c: pg.Client, text: string, params: unknown[]): Promise<string | null> {
  try {
    const r = await c.query(text, params);
    if (r.rowCount !== 1) return `expected one row, got ${r.rowCount}`;
    return null;
  } catch (e) {
    const err = e as pg.DatabaseError;
    return `${err.code}: ${err.message}`;
  }
}

/** One attempt in a savepoint that is always rolled back, so the row keeps its `from` state. */
async function attempt(text: string, params: unknown[]): Promise<string | null> {
  await sql.query('SAVEPOINT attempt');
  try {
    return await tryOn(sql, text, params);
  } finally {
    await sql.query('ROLLBACK TO SAVEPOINT attempt');
  }
}

async function rolledBack(fn: () => Promise<void>): Promise<void> {
  await sql.query('BEGIN');
  try {
    await fn();
  } finally {
    await sql.query('ROLLBACK');
  }
}

const refusal = (table: string, from: string, to: string) =>
  `23514: invalid status transition on ${table}: ${from} -> ${to}`;

/**
 * Attempts every (from, to) pair and returns the accepted ones; any failure other than the
 * trigger's refusal of that exact pair fails the test.
 */
async function acceptedPairs(
  table: string,
  states: readonly string[],
  insert: (from: string) => Promise<string>,
): Promise<string[]> {
  const accepted: string[] = [];
  await rolledBack(async () => {
    for (const from of states) {
      const id = await insert(from);
      // Updates that leave status out of the SET list are never checked.
      const other =
        table === 'campaign_invitations'
          ? `UPDATE ${table} SET expires_at = expires_at + interval '1 day' WHERE id = $1`
          : `UPDATE ${table} SET updated_at = now() WHERE id = $1`;
      expect(await attempt(other, [id]), `${table} non-status update in ${from}`).toBeNull();
      for (const to of states) {
        const r = await attempt(`UPDATE ${table} SET status = $2 WHERE id = $1`, [id, to]);
        if (r === null) accepted.push(`${from} -> ${to}`);
        else expect(r, `${table} ${from} -> ${to}`).toBe(refusal(table, from, to));
      }
    }
  });
  return accepted;
}

const pairs = (states: readonly string[], allowed: (from: string, to: string) => boolean) =>
  states.flatMap((from) =>
    states.filter((to) => to === from || allowed(from, to)).map((to) => `${from} -> ${to}`),
  );

describe('campaigns.status (STATE_MACHINES §1, C1–C22)', () => {
  it('accepts exactly CAMPAIGN_TRANSITIONS, same-status writes and non-status updates', async () => {
    const accepted = await acceptedPairs('campaigns', CAMPAIGN_STATUSES, (from) =>
      insertCampaign(sql, from as CampaignStatus),
    );
    expect(accepted).toEqual(
      pairs(CAMPAIGN_STATUSES, (from, to) =>
        CAMPAIGN_TRANSITIONS[from as CampaignStatus].includes(to as CampaignStatus),
      ),
    );
    // The table really refuses something (guards against a vacuous comparison).
    expect(accepted).not.toContain('ACTIVE -> DRAFT');
    expect(accepted).not.toContain('ARCHIVED -> DRAFT');
  });

  it('C18: SUSPENDED returns to status_before_suspension only (plus C19 to CANCELLED)', async () => {
    await rolledBack(async () => {
      for (const before of SUSPENDABLE_STATUSES) {
        const id = await insertCampaign(sql, 'SUSPENDED', before);
        for (const to of CAMPAIGN_STATUSES) {
          if (to === 'SUSPENDED') continue;
          // Reinstate clears status_before_suspension in the same UPDATE (adminDecision).
          const r = await attempt(
            'UPDATE campaigns SET status = $2, status_before_suspension = NULL WHERE id = $1',
            [id, to],
          );
          if (to === before || CAMPAIGN_TRANSITIONS.SUSPENDED.includes(to)) {
            expect(r, `SUSPENDED (from ${before}) -> ${to}`).toBeNull();
          } else {
            expect(r, `SUSPENDED (from ${before}) -> ${to}`).toBe(
              refusal('campaigns', 'SUSPENDED', to),
            );
          }
        }
      }
      // No recorded prior state: only C19 leaves SUSPENDED.
      const orphan = await insertCampaign(sql, 'SUSPENDED', null);
      expect(
        await attempt('UPDATE campaigns SET status = $2 WHERE id = $1', [orphan, 'ACTIVE']),
      ).toBe(refusal('campaigns', 'SUSPENDED', 'ACTIVE'));
      expect(
        await attempt('UPDATE campaigns SET status = $2 WHERE id = $1', [orphan, 'CANCELLED']),
      ).toBeNull();
    });
  });

  it('suspend and reinstate as the service writes them (prior state set in the same UPDATE)', async () => {
    await rolledBack(async () => {
      const id = await insertCampaign(sql, 'PAUSED');
      expect(
        await tryOn(
          sql,
          `UPDATE campaigns SET status = 'SUSPENDED', status_before_suspension = status WHERE id = $1`,
          [id],
        ),
      ).toBeNull();
      expect(
        await attempt(
          `UPDATE campaigns SET status = 'ACTIVE', status_before_suspension = NULL WHERE id = $1`,
          [id],
        ),
      ).toBe(refusal('campaigns', 'SUSPENDED', 'ACTIVE'));
      expect(
        await tryOn(
          sql,
          `UPDATE campaigns SET status = 'PAUSED', status_before_suspension = NULL WHERE id = $1`,
          [id],
        ),
      ).toBeNull();
    });
  });
});

describe('campaign_applications.status (STATE_MACHINES §2, A2–A5)', () => {
  it('accepts PENDING to ACCEPTED, DECLINED, WITHDRAWN or EXPIRED only; the rest is terminal', async () => {
    const accepted = await acceptedPairs('campaign_applications', APPLICATION_STATUSES, (from) =>
      insertApplication(sql, from),
    );
    expect(accepted).toEqual(
      pairs(APPLICATION_STATUSES, (from, to) => from === 'PENDING' && to !== 'PENDING'),
    );
  });
});

describe('campaign_invitations.status (STATE_MACHINES §7a)', () => {
  it.each(CAMPAIGN_INVITATION_TYPES)(
    '%s: accepts only the documented transitions out of PENDING; the rest is terminal',
    async (type) => {
      const accepted = await acceptedPairs(
        'campaign_invitations',
        CAMPAIGN_INVITATION_STATUSES,
        (from) => insertInvitation(sql, type, from),
      );
      // ACCEPTED and DECLINED are ASSIGNED transitions; a LINK stays PENDING for other creators.
      const outOfPending =
        type === 'ASSIGNED'
          ? ['ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED']
          : ['REVOKED', 'EXPIRED'];
      expect(accepted).toEqual(
        pairs(
          CAMPAIGN_INVITATION_STATUSES,
          (from, to) => from === 'PENDING' && outOfPending.includes(to),
        ),
      );
    },
  );

  it('using an invitation (joining.ts consumeInvitation) keeps a LINK PENDING and accepts an ASSIGNED one', async () => {
    const consume = `
      UPDATE campaign_invitations
         SET use_count = use_count + 1,
             status = CASE WHEN type = 'ASSIGNED' THEN 'ACCEPTED'::campaign_invitation_status ELSE status END
       WHERE id = $1 AND status = 'PENDING'
       RETURNING status::text AS status, use_count`;
    await rolledBack(async () => {
      const link = await insertInvitation(sql, 'LINK', 'PENDING');
      const assigned = await insertInvitation(sql, 'ASSIGNED', 'PENDING');
      expect((await sql.query(consume, [link])).rows).toEqual([
        { status: 'PENDING', use_count: 1 },
      ]);
      expect((await sql.query(consume, [link])).rows).toEqual([
        { status: 'PENDING', use_count: 2 },
      ]);
      expect((await sql.query(consume, [assigned])).rows).toEqual([
        { status: 'ACCEPTED', use_count: 1 },
      ]);
    });
  });
});

describe('concurrent writers: the second UPDATE is checked against the committed state', () => {
  /** Waits until the backend `pid` is blocked on a lock (the row lock the first writer holds). */
  async function waitForLockWait(pid: number) {
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const r = await sql.query<{ wait_event_type: string | null }>(
        'SELECT wait_event_type FROM pg_stat_activity WHERE pid = $1',
        [pid],
      );
      if (r.rows[0]?.wait_event_type === 'Lock') return;
      await new Promise((res) => setTimeout(res, 25));
    }
    throw new Error('the second writer never waited on the row lock');
  }

  /**
   * The first writer moves the row and holds its lock; the second, which last saw the old state,
   * writes its own target with no status guard (as a buggy writer would). Once it is waiting on
   * the lock the first commits, and the second then runs against the committed row.
   */
  async function race(table: string, id: string, first: string, second: string) {
    const a = await connect();
    const b = await connect();
    try {
      const pid = (await b.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
      await a.query('BEGIN');
      await a.query(`UPDATE ${table} SET status = $2 WHERE id = $1`, [id, first]);
      const pending = tryOn(b, `UPDATE ${table} SET status = $2 WHERE id = $1`, [id, second]);
      await waitForLockWait(pid);
      await a.query('COMMIT');
      return await pending;
    } finally {
      await a.end();
      await b.end();
    }
  }

  const statusOf = async (table: string, id: string) =>
    (await sql.query<{ status: string }>(`SELECT status::text FROM ${table} WHERE id = $1`, [id]))
      .rows[0]!.status;

  it('campaign ACTIVE: a cancel commits first, so a racing pause is refused (CANCELLED -> PAUSED)', async () => {
    const id = await insertCampaign(sql, 'ACTIVE');
    expect(await race('campaigns', id, 'CANCELLED', 'PAUSED')).toBe(
      refusal('campaigns', 'CANCELLED', 'PAUSED'),
    );
    expect(await statusOf('campaigns', id)).toBe('CANCELLED');
  });

  it('campaign ACTIVE: a pause commits first, so a racing close (valid from PAUSED, C11) applies', async () => {
    const id = await insertCampaign(sql, 'ACTIVE');
    expect(await race('campaigns', id, 'PAUSED', 'SUBMISSIONS_CLOSED')).toBeNull();
    expect(await statusOf('campaigns', id)).toBe('SUBMISSIONS_CLOSED');
  });

  it('application PENDING: a withdrawal commits first, so a racing accept is refused', async () => {
    const id = await insertApplication(sql, 'PENDING');
    expect(await race('campaign_applications', id, 'WITHDRAWN', 'ACCEPTED')).toBe(
      refusal('campaign_applications', 'WITHDRAWN', 'ACCEPTED'),
    );
    expect(await statusOf('campaign_applications', id)).toBe('WITHDRAWN');
  });

  it('assigned invitation PENDING: a revocation commits first, so a racing accept is refused', async () => {
    const id = await insertInvitation(sql, 'ASSIGNED', 'PENDING');
    expect(await race('campaign_invitations', id, 'REVOKED', 'ACCEPTED')).toBe(
      refusal('campaign_invitations', 'REVOKED', 'ACCEPTED'),
    );
    expect(await statusOf('campaign_invitations', id)).toBe('REVOKED');
  });
});
