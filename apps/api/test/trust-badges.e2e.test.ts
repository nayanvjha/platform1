import { CardBadges, MyBadges, PublicBadges, StaffBadges } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * HZ-11: a badge shows only while granted and true, carries its basis, can be revoked by staff but
 * granted by nobody, and no member can write one. TEST FIXTURES only.
 */
let h: Harness;
let pro: { token: string; userId: string; proId: string };
let slug: string;
let k: ReturnType<typeof conversationKit>;
const cookies: Record<string, string> = {};
const server = () => h.app.getHttpServer();
const setFlag = (enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb
            WHERE key = 'features.mvx_trust_badges'`;
const grant = (badge: string) => h.db.sql`
  INSERT INTO professional_badges (professional_id, badge, basis)
  VALUES (${pro.proId}, ${badge}, '[]'::jsonb) ON CONFLICT DO NOTHING`;
const pub = async () =>
  PublicBadges.parse(
    (await request(server()).get(`/api/v1/professionals/${slug}/badges`).expect(200)).body,
  ).badges;
const codes = async () => (await pub()).map((b) => b.code);
const mine = async () =>
  MyBadges.parse(
    (await request(server()).get('/api/v1/professionals/me/badges').set(bearer(pro.token))).body,
  );
const revoke = (who: string, badge: string) =>
  request(server())
    .post(`/api/v1/admin/professionals/${pro.proId}/badges/${badge}/revoke`)
    .set('Cookie', cookies[who]!)
    .set('Origin', ADMIN_ORIGIN)
    .set('X-Action-Reason', encodeURIComponent('A dispute was upheld for this professional'));

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 8 });
  k = conversationKit(h, '9883');
  pro = await k.verifiedPro('Meera Shah');
  const [row] = await h.db.sql<{ slug: string }[]>`
    SELECT slug FROM professionals WHERE id = ${pro.proId}`;
  slug = row!.slug;
  cookies.ops = await staffSession(h, 'ops@tatva.test', 'ops');
  cookies.support = await staffSession(h, 'support@tatva.test', 'support');
});
afterAll(async () => {
  await h?.close();
});

describe('trust badges', () => {
  it('answers 404 everywhere while the switch is off', async () => {
    await setFlag(false);
    await grant('verified');
    await request(server()).get(`/api/v1/professionals/${slug}/badges`).expect(404);
    await request(server()).get(`/api/v1/professionals/badges/cards?ids=${pro.proId}`).expect(404);
    await request(server())
      .get('/api/v1/professionals/me/badges')
      .set(bearer(pro.token))
      .expect(404);
    await revoke('ops', 'verified').expect(404);
    await setFlag(true);
  });

  it('lets no member or staff role write a grant', async () => {
    const [r] = await h.db.sql<Record<string, boolean>[]>`
      SELECT has_table_privilege('tatva_app', 'professional_badges', 'INSERT') AS app_insert,
             has_table_privilege('tatva_app', 'professional_badges', 'UPDATE') AS app_update,
             has_table_privilege('tatva_app', 'professional_badges', 'DELETE') AS app_delete,
             has_table_privilege('tatva_admin', 'professional_badges', 'INSERT') AS admin_insert,
             has_column_privilege('tatva_admin', 'professional_badges', 'badge', 'UPDATE') AS admin_badge`;
    expect(Object.values(r!)).toEqual([false, false, false, false, false]);
  });

  it('shows a granted badge only while its fact holds, each with a basis', async () => {
    // Granted, but no COA claim is verified: not shown.
    await grant('coa_checked');
    const shown = await pub();
    expect(shown.map((b) => b.code)).toEqual(['verified']);
    expect(shown[0]!.basis.length).toBeGreaterThan(0);
    const own = await mine();
    expect(own.held.map((b) => b.code)).toEqual(['verified']);
    expect(own.to_earn.map((b) => b.code)).toContain('well_reviewed');
  });

  it('shows no badge on a sample profile: nobody was checked', async () => {
    const sample = (on: boolean) =>
      h.db.sql`UPDATE professionals SET is_sample = ${on} WHERE id = ${pro.proId}`;
    const card = async () =>
      CardBadges.parse(
        (
          await request(server())
            .get(`/api/v1/professionals/badges/cards?ids=${pro.proId}`)
            .expect(200)
        ).body,
      ).items[0]!.badges.length;
    expect(await card()).toBe(1);
    await sample(true);
    expect(await codes()).toEqual([]);
    expect(await card()).toBe(0);
    await sample(false);
    expect(await codes()).toEqual(['verified']);
  });

  it('gives a card at most three, in priority order', async () => {
    const [staff] = await h.db.sql<{ id: string }[]>`SELECT id FROM staff LIMIT 1`;
    await h.db.sql`INSERT INTO professional_claims
        (professional_id, kind, value, state, decided_by_staff_id, decided_at)
      VALUES (${pro.proId}, 'coa', 'CA/2020/12345', 'verified', ${staff!.id}, now())`;
    await h.db.sql`
      WITH clients AS (
        INSERT INTO users (phone, name, status, active_role)
        SELECT '+9198839' || lpad(n::text, 5, '0'), 'Fixture ' || n, 'active', 'homeowner'
          FROM generate_series(1, 10) n
        RETURNING id)
      INSERT INTO conversations (homeowner_user_id, professional_id, status, first_reply_at)
      SELECT id, ${pro.proId}, 'active', now() + interval '1 hour' FROM clients`;
    await h.db.sql`
      INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                            accepted_estimate_version, accepted_at, created_by_user_id)
      SELECT id, homeowner_user_id, professional_id, 'Kitchen', 'active', 1, now(), ${pro.userId}
        FROM conversations WHERE professional_id = ${pro.proId} LIMIT 1`;
    await grant('jobs_on_tatva');
    await grant('responds_quickly');
    expect(await codes()).toEqual(['verified', 'coa_checked', 'responds_quickly', 'jobs_on_tatva']);
    const cards = CardBadges.parse(
      (await request(server()).get(`/api/v1/professionals/badges/cards?ids=${pro.proId}`)).body,
    );
    expect(cards.items[0]!.badges.map((b) => b.code)).toEqual([
      'verified',
      'coa_checked',
      'responds_quickly',
    ]);
  });

  it('keeps the same order on a card whatever order badges were given in (AC-6, five sets)', async () => {
    const card = async () =>
      (
        CardBadges.parse(
          (await request(server()).get(`/api/v1/professionals/badges/cards?ids=${pro.proId}`)).body,
        ).items[0]?.badges ?? []
      ).map((b) => b.code);
    const sets: [string[], string[]][] = [
      [
        ['jobs_on_tatva', 'coa_checked', 'verified'],
        ['verified', 'coa_checked', 'jobs_on_tatva'],
      ],
      [
        ['jobs_on_tatva', 'responds_quickly', 'verified'],
        ['verified', 'responds_quickly', 'jobs_on_tatva'],
      ],
      [
        ['jobs_on_tatva', 'responds_quickly', 'coa_checked'],
        ['coa_checked', 'responds_quickly', 'jobs_on_tatva'],
      ],
      [['jobs_on_tatva'], ['jobs_on_tatva']],
      [
        ['jobs_on_tatva', 'responds_quickly', 'coa_checked', 'verified'],
        ['verified', 'coa_checked', 'responds_quickly'],
      ],
    ];
    for (const [given, shown] of sets) {
      await h.db.sql`DELETE FROM professional_badges WHERE professional_id = ${pro.proId}`;
      for (const code of given) await grant(code);
      expect(await card()).toEqual(shown);
      expect(await card()).toEqual(shown);
    }
  });

  it('lets staff revoke with a reason and a hold, once, and never grant', async () => {
    await revoke('support', 'jobs_on_tatva').expect(403);
    await revoke('ops', 'top_rated').expect(400);
    await revoke('ops', 'jobs_on_tatva').expect(200);
    await revoke('ops', 'jobs_on_tatva').expect(409);
    await request(server())
      .post(`/api/v1/admin/professionals/${pro.proId}/badges/jobs_on_tatva`)
      .set('Cookie', cookies.ops!)
      .set('Origin', ADMIN_ORIGIN)
      .expect(404);
    expect(await codes()).not.toContain('jobs_on_tatva');
    const own = await mine();
    expect(own.removed).toMatchObject([
      { code: 'jobs_on_tatva', reason: 'A dispute was upheld for this professional' },
    ]);
    const history = await request(server())
      .get(`/api/v1/admin/professionals/${pro.proId}/badges`)
      .set('Cookie', cookies.ops!)
      .set('Origin', ADMIN_ORIGIN)
      .expect(200);
    await request(server())
      .get(`/api/v1/admin/professionals/${pro.proId}/badges`)
      .set('Cookie', cookies.support!)
      .set('Origin', ADMIN_ORIGIN)
      .expect(403);
    expect(StaffBadges.parse(history.body).items.some((i) => i.revoked_at !== null)).toBe(true);
    const audit = await h.db
      .sql`SELECT 1 FROM audit_log WHERE action = 'professional.badge_revoke'`;
    expect(audit).toHaveLength(1);
  });

  it('follows the profile page: blocks both ways and the published minimum', async () => {
    const blocker = await k.homeowner('Ira Shah', 'homeowner');
    const blocked = await k.homeowner('Dev Kapoor', 'homeowner');
    const reader = await k.homeowner('Neha Bose', 'homeowner');
    await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id)
                   VALUES (${blocker.userId}, ${pro.userId}), (${pro.userId}, ${blocked.userId})`;
    const seen = async (token?: string) => {
      const [page, card] = [
        request(server()).get(`/api/v1/professionals/${slug}/badges`),
        request(server()).get(`/api/v1/professionals/badges/cards?ids=${pro.proId}`),
      ].map((r) => (token ? r.set(bearer(token)) : r));
      return [(await page!).status, CardBadges.parse((await card!.expect(200)).body).items.length];
    };
    expect(await seen(blocker.token)).toEqual([404, 0]);
    expect(await seen(blocked.token)).toEqual([404, 0]);
    expect(await seen(reader.token)).toEqual([200, 1]);
    expect(await seen()).toEqual([200, 1]);
    const gate = (enabled: boolean) => h.db.sql`
      INSERT INTO settings (key, value, description)
      VALUES ('features.mvx_pro_gate', ${JSON.stringify({ enabled })}::jsonb, 'test')
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    await gate(true);
    try {
      // The fixture has no published projects, so it is under the minimum.
      expect(await seen()).toEqual([404, 0]);
    } finally {
      await gate(false);
    }
  });

  it('hides every badge of a suspended account at once', async () => {
    await h.db.sql`UPDATE users SET status = 'suspended', suspended_at = now(),
                    suspension_reason_code = 'other' WHERE id = ${pro.userId}`;
    await request(server()).get(`/api/v1/professionals/${slug}/badges`).expect(404);
    const cards = CardBadges.parse(
      (await request(server()).get(`/api/v1/professionals/badges/cards?ids=${pro.proId}`)).body,
    );
    expect(cards.items).toEqual([]);
  });
});
