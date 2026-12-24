import { connectAs, createTempDatabase } from '@tatva/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runTrustBadges } from '../src/jobs/trust-badges';

/** HZ-11 FR-2: grant, remove, hold and rerun, with the worker's own rights. TEST FIXTURES only. */
let temp: Awaited<ReturnType<typeof createTempDatabase>>;
let worker: ReturnType<typeof connectAs>;
let proId: string;

const flag = (enabled: boolean) => temp.sql`
  UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb
   WHERE key = 'features.mvx_trust_badges'`;
const status = (s: string) =>
  temp.sql.unsafe(`UPDATE professionals SET verification_status = '${s}' WHERE id = '${proId}'`);
const open = async () =>
  (
    await temp.sql<{ badge: string }[]>`
      SELECT badge FROM professional_badges WHERE revoked_at IS NULL ORDER BY badge`
  ).map((r) => r.badge);

beforeAll(async () => {
  temp = await createTempDatabase();
  worker = connectAs(temp.url, 'tatva_worker');
  const [u] = await temp.sql<{ id: string }[]>`
    INSERT INTO users (phone, name, status, active_role)
    VALUES ('+919800000911', 'Fixture Pro', 'active', 'homeowner') RETURNING id`;
  const [category] = await temp.sql<{ id: string }[]>`
    SELECT id FROM categories WHERE slug = 'painters'`;
  const [pro] = await temp.sql<{ id: string }[]>`
    INSERT INTO professionals (user_id, slug, display_name, primary_category_id)
    VALUES (${u!.id}, 'fixture-badge-pro', 'Fixture Pro', ${category!.id}) RETURNING id`;
  proId = pro!.id;
  await temp.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                  WHERE id = ${proId}`;
});
afterAll(async () => {
  await worker?.end();
  await temp?.drop();
});

describe('HZ-11 badge job', () => {
  it('does nothing while the switch is off', async () => {
    await flag(false);
    expect(await runTrustBadges(worker)).toEqual({ granted: 0, removed: 0 });
    expect(await open()).toEqual([]);
  });

  it('grants what the facts support, once', async () => {
    await flag(true);
    expect(await runTrustBadges(worker)).toEqual({ granted: 1, removed: 0 });
    expect(await runTrustBadges(worker)).toEqual({ granted: 0, removed: 0 });
    expect(await open()).toEqual(['verified']);
  });

  it('removes it when the fact stops, and grants again when it returns', async () => {
    await status('needs_more');
    expect(await runTrustBadges(worker)).toEqual({ granted: 0, removed: 1 });
    expect(await open()).toEqual([]);
    await status('verified');
    expect(await runTrustBadges(worker)).toEqual({ granted: 1, removed: 0 });
  });

  it('does not grant through a staff hold', async () => {
    await temp.sql`UPDATE professional_badges
                      SET revoked_at = now(), held_until = now() + interval '30 days'
                    WHERE revoked_at IS NULL`;
    expect(await runTrustBadges(worker)).toEqual({ granted: 0, removed: 0 });
    await temp.sql`UPDATE professional_badges SET held_until = now() - interval '1 day'`;
    expect(await runTrustBadges(worker)).toEqual({ granted: 1, removed: 0 });
  });

  // AC-7: a new database, ten thousand verified professionals, one run that grants and one that
  // finds nothing to change. The target is 60 seconds.
  it('runs over ten thousand professionals inside a minute, first run and second', async () => {
    await temp.sql`
      INSERT INTO users (id, phone, name, status, active_role)
      SELECT md5('bulk-user' || g)::uuid, '+9170' || lpad(g::text, 8, '0'), 'Bulk ' || g,
             'active', 'homeowner'
        FROM generate_series(1, 10000) g`;
    await temp.sql`
      INSERT INTO professionals (user_id, slug, display_name, primary_category_id,
                                 verification_status, verified_at)
      SELECT md5('bulk-user' || g)::uuid, 'bulk-pro-' || g, 'Bulk Pro ' || g,
             (SELECT id FROM categories WHERE slug = 'painters'), 'verified', now()
        FROM generate_series(1, 10000) g`;
    const run = async () => {
      const at = performance.now();
      const result = await runTrustBadges(worker);
      expect(performance.now() - at).toBeLessThanOrEqual(60_000);
      return result;
    };
    expect(await run()).toEqual({ granted: 10_000, removed: 0 });
    expect(await run()).toEqual({ granted: 0, removed: 0 });
  }, 150_000);
});
