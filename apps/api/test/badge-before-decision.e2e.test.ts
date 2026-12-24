import { CardBadges, DirectoryList, MyBadges, PublicBadges } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { verificationKit } from './verification';

/**
 * QA-04 AC-5 (MK-4, FR-6): no verified badge appears before a staff decision record, on the three
 * surfaces a homeowner or the professional reads: the search card, the public profile and the
 * professional's own badge list on the phone. A stored grant row alone never shows. TEST FIXTURES.
 */
let h: Harness;
let v: ReturnType<typeof verificationKit>;
const server = () => h.app.getHttpServer();
const on = (key: string) => h.db.sql`
  INSERT INTO settings (key, value, description) VALUES (${key}, '{"enabled":true}'::jsonb, 'test')
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 6 });
  v = verificationKit(h, '9771');
  await on('features.mvx_trust_badges');
  await on('features.mvx_directory_v2');
});
afterAll(async () => {
  await h?.close();
});

async function surfaces(pro: { token: string; proId: string }) {
  const [row] = await h.db.sql<{ slug: string }[]>`
    SELECT slug FROM professionals WHERE id = ${pro.proId}`;
  const list = DirectoryList.parse(
    (
      await request(server())
        .post('/api/v1/professionals/directory')
        .send({ category: 'carpenters', limit: 50 })
        .expect(200)
    ).body,
  );
  const cards = CardBadges.parse(
    (await request(server()).get(`/api/v1/professionals/badges/cards?ids=${pro.proId}`).expect(200))
      .body,
  );
  const profile = await request(server()).get(`/api/v1/professionals/${row!.slug}/badges`);
  const own = MyBadges.parse(
    (
      await request(server())
        .get('/api/v1/professionals/me/badges')
        .set(bearer(pro.token))
        .expect(200)
    ).body,
  );
  return {
    search: [
      ...list.data.filter((c) => c.id === pro.proId).map(() => 'listed'),
      ...cards.items.flatMap((i) => i.badges.map((b) => b.code)),
    ],
    profile:
      profile.status === 404 ? [] : PublicBadges.parse(profile.body).badges.map((b) => b.code),
    own: own.held.map((b) => b.code),
  };
}

describe('no verified badge before a decision', () => {
  it('shows none on the search card, the profile or the own list until staff decide', async () => {
    const pro = await v.professional('TEST Waiting Studio');
    const nothing = { search: [], profile: [], own: [] };
    expect(await surfaces(pro)).toEqual(nothing);

    await v.submit(pro.token, await v.body(pro.token)).expect(201);
    expect(await surfaces(pro)).toEqual(nothing);

    // Even a grant row that should not be there shows nowhere while no decision exists.
    await h.db.sql`INSERT INTO professional_badges (professional_id, badge, basis)
                   VALUES (${pro.proId}, 'verified', '[]'::jsonb)`;
    expect(await surfaces(pro)).toEqual(nothing);

    const [c] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM verification_cases WHERE professional_id = ${pro.proId}`;
    await v.decide(c!.id, 'verified');
    const after = await surfaces(pro);
    expect(after.search).toContain('verified');
    expect(after.profile).toEqual(['verified']);
    expect(after.own).toEqual(['verified']);
  });

  it('shows none after a rejection', async () => {
    await h.valkey.flushdb();
    const pro = await v.professional('TEST Rejected Studio');
    await v.submit(pro.token, await v.body(pro.token)).expect(201);
    const [c] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM verification_cases WHERE professional_id = ${pro.proId}`;
    await v.decide(c!.id, 'rejected');
    expect(await surfaces(pro)).toEqual({ search: [], profile: [], own: [] });
  });
});
