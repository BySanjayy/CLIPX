import pg from 'pg';
import { uniqueEmail, verifiedUser } from './helpers';

export const tag = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function withDb<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** Runtime flags are shared DB state; tests that need one on must turn it off again. */
export function setFlag(key: string, enabled: boolean) {
  return withDb((c) =>
    c.query(
      `INSERT INTO feature_flags (key, description, enabled, rules, updated_at, version)
       VALUES ($1, $1, $2, '{}', now(), 1)
       ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()`,
      [key, enabled],
    ),
  );
}

/** A brand organization owner created through the API (returns the API client too). */
export async function brandOwner(name = 'E2E Journey Co') {
  const email = uniqueEmail('journey-brand');
  const c = await verifiedUser(email, { intent: 'brand', organizationName: name });
  const orgs = await (await c.get('/organizations')).json();
  const me = await (await c.get('/me')).json();
  return { c, email, orgId: orgs.data[0].id as string, userId: me.data.id as string };
}

/**
 * ACTIVE campaign with a YouTube platform and a published rule version, inserted directly
 * (the builder and approval flow are covered by campaign-builder.spec.ts). Not a real offer.
 * `status` inserts the same row in another state: a live campaign cannot be moved back
 * (STATE_MACHINES §1; the database's status trigger refuses the jump).
 */
export async function seedActiveCampaign(
  owner: { orgId: string; userId: string },
  title: string,
  visibility: 'PUBLIC' | 'APPLICATION_ONLY' = 'PUBLIC',
  status: 'ACTIVE' | 'PENDING_REVIEW' = 'ACTIVE',
) {
  const slug = `e2e-${tag()}`;
  const rules = { ratePerThousandViewsMinor: '10000', minimumEligibleViews: 1000 };
  return withDb(async (client) => {
    await client.query('BEGIN');
    try {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO campaigns (id, organization_id, title, slug, short_description, description,
           content_type, reward_model, reward_rules, requested_reward_budget_minor, visibility,
           status, starts_at, ends_at, application_questions, created_by_id, updated_at,
           submitted_for_review_at)
         VALUES (gen_random_uuid(), $1, $2, $3, 'E2E journey campaign.', 'Seeded by e2e. Not a real offer.',
           'CLIPPING', 'CPM', $4::jsonb, 5000000, $5, $8::campaign_status, now() - interval '1 day',
           now() + interval '30 days', $6, $7, now(),
           CASE WHEN $8::campaign_status = 'PENDING_REVIEW' THEN now() END)
         RETURNING id`,
        [
          owner.orgId,
          title,
          slug,
          JSON.stringify(rules),
          visibility,
          visibility === 'APPLICATION_ONLY' ? ['Which channel will you post on?'] : [],
          owner.userId,
          status,
        ],
      );
      const id = rows[0]!.id;
      await client.query(
        `INSERT INTO campaign_platforms (campaign_id, platform) VALUES ($1, 'YOUTUBE')`,
        [id],
      );
      const rv = await client.query<{ id: string }>(
        `INSERT INTO campaign_rule_versions (id, campaign_id, version_number, reward_model, content_type,
           visibility, snapshot, created_by_id)
         VALUES (gen_random_uuid(), $1, 1, 'CPM', 'CLIPPING', $2, $3::jsonb, $4) RETURNING id`,
        [
          id,
          visibility,
          JSON.stringify({ title, rewardRules: rules, platforms: ['YOUTUBE'] }),
          owner.userId,
        ],
      );
      await client.query('UPDATE campaigns SET active_rule_version_id = $1 WHERE id = $2', [
        rv.rows[0]!.id,
        id,
      ]);
      await client.query('COMMIT');
      return { id, slug, title };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
  });
}
