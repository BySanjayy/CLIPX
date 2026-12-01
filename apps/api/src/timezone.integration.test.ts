/**
 * Review batch C, finding F3: the API on a database whose default TimeZone is not UTC.
 *
 * Dates written through Prisma must be the same instants the server compares with now() in raw
 * SQL: discovery windows (starts_at, ends_at, submission_deadline_at, featured placements) and
 * invitation expiry (`expires_at > now()`). Each block runs the real API against a database
 * whose default TimeZone is UTC, Asia/Kolkata (fixed +05:30) or America/New_York (DST); the
 * client-side root of the fix is tested in packages/database (timezone.integration.test.ts).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setupApi, type ApiHarness, type TestClient } from './test-helpers';
import {
  brand,
  connect,
  creator,
  makeCampaign,
  type Actor,
  type BrandActor,
} from './modules/marketplace/testing';

const ZONES = ['UTC', 'Asia/Kolkata', 'America/New_York'] as const;
const API = '/api/v1';
const MINUTE = 60_000;
const DAY = 86_400_000;
const fromNow = (ms: number) => new Date(Date.now() + ms);

let seq = 0;
const tok = () => `tz${Date.now().toString(36)}${++seq}`;
const ids = (res: { body: { data: { items: { id: string }[] } } }) =>
  res.body.data.items.map((c) => c.id);

describe.each(ZONES)('API on a database whose default TimeZone is %s', (zone) => {
  let h: ApiHarness;
  let owner: BrandActor;
  let anon: TestClient;

  beforeAll(async () => {
    h = await setupApi({ SANDBOX_PLATFORM_CONNECTIONS_ENABLED: 'true' }, { timeZone: zone });
    await h.setFlag('sandbox.platform_connections', true);
    owner = await brand(h, 'Zone Brand');
    anon = await h.client();
  }, 240_000);
  afterAll(async () => h?.close());
  beforeEach(() => h.rebuild());

  async function connectedCreator(): Promise<Actor> {
    const c = await creator(h);
    await connect(h, c.userId, 'YOUTUBE');
    return c;
  }

  it('the database default is this zone and the API connection still runs in UTC', async () => {
    const defaults = await h.db.$queryRaw<{ setting: string }[]>`
      SELECT unnest(s.setconfig) AS setting FROM pg_db_role_setting s
      JOIN pg_database d ON d.oid = s.setdatabase
      WHERE d.datname = current_database() AND s.setrole = 0`;
    expect(defaults.map((d) => d.setting.toLowerCase())).toContain(
      `timezone=${zone.toLowerCase()}`,
    );
    expect(await h.db.$queryRawUnsafe('SHOW TimeZone')).toEqual([{ TimeZone: 'UTC' }]);
  });

  it('discovery "joinable" follows starts_at, ends_at and the submission deadline to the minute', async () => {
    const t = tok();
    const live = await makeCampaign(h, owner, {
      title: `${t} live`,
      startsAt: fromNow(-MINUTE),
      endsAt: fromNow(MINUTE),
    });
    await makeCampaign(h, owner, {
      title: `${t} not started`,
      startsAt: fromNow(MINUTE),
      endsAt: fromNow(DAY),
    });
    await makeCampaign(h, owner, {
      title: `${t} ended`,
      startsAt: fromNow(-DAY),
      endsAt: fromNow(-MINUTE),
    });
    const deadlineAhead = await makeCampaign(h, owner, {
      title: `${t} deadline ahead`,
      submissionDeadlineAt: fromNow(MINUTE),
    });
    await makeCampaign(h, owner, {
      title: `${t} deadline passed`,
      submissionDeadlineAt: fromNow(-MINUTE),
    });

    const all = await anon.get(`${API}/campaigns?search=${t}`).expect(200);
    expect(all.body.data.total).toBe(5);
    const joinable = await anon.get(`${API}/campaigns?search=${t}&joinable=true`).expect(200);
    expect(new Set(ids(joinable))).toEqual(new Set([live.id, deadlineAhead.id]));
    expect(joinable.body.data.total).toBe(2);
    // The same for a signed-in creator with a connected account.
    const fan = await connectedCreator();
    const mine = await fan.client.get(`${API}/campaigns?search=${t}&joinable=true`).expect(200);
    expect(new Set(ids(mine))).toEqual(new Set([live.id, deadlineAhead.id]));
  });

  it('discovery "featured" follows the placement window to the minute', async () => {
    const t = tok();
    const current = await makeCampaign(h, owner, { title: `${t} current` });
    const upcoming = await makeCampaign(h, owner, { title: `${t} upcoming` });
    const over = await makeCampaign(h, owner, { title: `${t} over` });
    await h.db.featuredPlacement.createMany({
      data: [
        {
          campaignId: current.id,
          createdById: owner.userId,
          startsAt: fromNow(-MINUTE),
          endsAt: fromNow(MINUTE),
        },
        { campaignId: upcoming.id, createdById: owner.userId, startsAt: fromNow(MINUTE) },
        {
          campaignId: over.id,
          createdById: owner.userId,
          startsAt: fromNow(-DAY),
          endsAt: fromNow(-MINUTE),
        },
      ],
    });
    const res = await anon.get(`${API}/campaigns?search=${t}&featured=true`).expect(200);
    expect(ids(res)).toEqual([current.id]);
  });

  it('a LINK invitation expiring in 10 minutes is accepted; one expired 1 minute ago is refused', async () => {
    const priv = await makeCampaign(h, owner, { visibility: 'PRIVATE' });
    const link = async (expiresAt: Date) => {
      const created = await owner.client
        .post(`${API}/campaigns/${priv.id}/invitations`, { type: 'LINK', expiresInDays: 1 })
        .expect(201);
      const { id, token } = created.body.data as { id: string; token: string };
      await h.db.campaignInvitation.update({ where: { id }, data: { expiresAt } });
      return { id, token };
    };
    const valid = await link(fromNow(10 * MINUTE));
    const expired = await link(fromNow(-MINUTE));

    // What the server's own clock says about the two rows.
    const rows = await h.db.$queryRaw<{ id: string; live: boolean }[]>`
      SELECT id::text AS id, expires_at > now() AS live FROM campaign_invitations
      WHERE campaign_id = ${priv.id}::uuid`;
    expect(new Map(rows.map((r) => [r.id, r.live]))).toEqual(
      new Map([
        [valid.id, true],
        [expired.id, false],
      ]),
    );

    const late = await connectedCreator();
    const refused = await late.client.post(
      `${API}/campaign-invitations/${expired.token}/accept`,
      {},
    );
    expect(refused.status, JSON.stringify(refused.body)).toBe(400);
    expect(refused.body.error.code).toBe('INVALID_TOKEN');

    const fan = await connectedCreator();
    const accepted = await fan.client.post(`${API}/campaign-invitations/${valid.token}/accept`, {});
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
    expect(accepted.body.data.membership.joinedVia).toBe('INVITATION');

    expect(
      await h.db.campaignMember.findMany({
        where: { campaignId: priv.id },
        select: { creatorId: true },
      }),
    ).toEqual([{ creatorId: fan.userId }]);
    const used = await h.db.campaignInvitation.findMany({
      where: { campaignId: priv.id },
      select: { id: true, useCount: true },
    });
    expect(new Map(used.map((u) => [u.id, u.useCount]))).toEqual(
      new Map([
        [valid.id, 1],
        [expired.id, 0],
      ]),
    );
  });
});
