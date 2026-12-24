import { TasteView } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * PT-01 interest onboarding and the preference profile. A member picks 3 to 8 rooms and styles, a
 * city and a budget feel; can read, change and reset them; nobody else can read them; account
 * erasure and reset remove every row. TEST FIXTURES only.
 */
let h: Harness;
let home: { token: string; userId: string };
let other: { token: string; userId: string };
let city: string;
const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const get = (token: string) =>
  request(server()).get('/api/v1/studio/preferences/taste').set(bearer(token));
const put = (token: string, body: object) =>
  request(server()).put('/api/v1/studio/preferences/taste').set(bearer(token)).send(body);
const reset = (token: string) =>
  request(server()).delete('/api/v1/studio/preferences/taste').set(bearer(token));
const view = async (token: string) => TasteView.parse((await get(token).expect(200)).body);
const chosen = async (userId: string) => {
  const [r] = await h.db.sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM user_interests WHERE user_id = ${userId} AND source = 'chosen'`;
  return r!.n;
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 15 });
  await setting('features.mvx_taste_onboarding', { enabled: true });
  await h.db
    .sql`UPDATE styles SET status = 'active' WHERE slug IN ('japandi', 'minimal', 'contemporary')`;
  const [c] = await h.db.sql<{ slug: string }[]>`
    SELECT city_slug AS slug FROM localities WHERE active ORDER BY city_slug LIMIT 1`;
  city = c!.slug;
  const make = memberFactory(h, '92370');
  home = await make('Taste Home', 'homeowner');
  other = await make('Taste Other', 'homeowner');
});

afterAll(async () => {
  if (h) await setting('features.mvx_taste_onboarding', { enabled: false });
  await h?.close();
});

describe('PT-01 taste profile', () => {
  it('is 404 while the switch is off', async () => {
    await setting('features.mvx_taste_onboarding', { enabled: false });
    await get(home.token).expect(404);
    await put(home.token, { rooms: ['kitchen', 'living', 'dining'] }).expect(404);
    await reset(home.token).expect(404);
    await setting('features.mvx_taste_onboarding', { enabled: true });
  });

  it('starts empty, offers 12 rooms (no "other"), the active styles and the cities', async () => {
    const v = await view(home.token);
    expect(v.taste).toMatchObject({ rooms: [], styles: [], onboarding: null, show_card: false });
    expect(v.options.rooms).toHaveLength(12);
    expect(v.options.rooms).not.toContain('other');
    expect(v.options.styles.map((s) => s.slug)).toEqual(expect.arrayContaining(['japandi']));
    // D-MVX-STYLES: a style without a library spec (Contemporary) still has its colour strip.
    for (const s of v.options.styles) expect(s.swatch.length, s.slug).toBeGreaterThanOrEqual(3);
    expect(v.options.cities.map((c) => c.slug)).toContain(city);
  });

  it('refuses 2 and 9 picks with the field path, accepts 3 and 8 (AC-2)', async () => {
    const two = await put(home.token, { rooms: ['kitchen'], styles: ['japandi'] }).expect(400);
    expect(two.body.error.code).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(two.body)).toContain('picks');
    const nine = await put(home.token, {
      rooms: ['kitchen', 'living', 'dining', 'bedroom', 'study', 'pooja', 'foyer', 'balcony'],
      styles: ['japandi'],
    }).expect(400);
    expect(JSON.stringify(nine.body)).toContain('picks');
    expect(await chosen(home.userId)).toBe(0);

    await put(home.token, {
      rooms: ['kitchen', 'living', 'dining', 'bedroom', 'study', 'pooja', 'foyer'],
      styles: ['japandi'],
    }).expect(200);
    const three = TasteView.parse(
      (
        await put(home.token, {
          rooms: ['living'],
          styles: ['japandi', 'minimal'],
          city_slug: city,
          budget_band: '5_to_15l',
          onboarding: 'done',
        }).expect(200)
      ).body,
    );
    expect(three.taste).toMatchObject({
      rooms: ['living'],
      styles: ['japandi', 'minimal'],
      city_slug: city,
      budget_band: '5_to_15l',
      onboarding: 'done',
      show_card: false,
    });
    expect(await chosen(home.userId)).toBe(3);
  });

  it('refuses an unknown style or city and a removal that leaves 2 picks', async () => {
    const bad = await put(home.token, { styles: ['no-such-style', 'japandi'], rooms: ['kitchen'] });
    expect(bad.status).toBe(400);
    expect(JSON.stringify(bad.body)).toContain('no-such-style');
    await put(home.token, { city_slug: 'atlantis' }).expect(400);
    // One style removed leaves living and japandi: 2 picks, refused; the stored 3 stay.
    await put(home.token, { styles: ['japandi'] }).expect(400);
    expect((await view(home.token)).taste.styles).toEqual(['japandi', 'minimal']);
  });

  it('is private: five ways for someone else to reach a member’s taste all fail (AC-5)', async () => {
    const mine = () => view(home.token).then((v) => v.taste);
    const before = await mine();
    expect(before.styles).toEqual(['japandi', 'minimal']);
    // 1. Another member's read shows their own empty taste.
    expect((await view(other.token)).taste).toMatchObject({
      rooms: [],
      styles: [],
      city_slug: null,
      budget_band: null,
    });
    // 2. A request that names the owner is refused.
    await request(server())
      .get(`/api/v1/studio/preferences/taste?user_id=${home.userId}`)
      .set(bearer(other.token))
      .expect((r) => {
        if (r.status === 200) expect(TasteView.parse(r.body).taste.styles).toEqual([]);
        else expect(r.status).toBe(400);
      });
    await put(other.token, { user_id: home.userId, styles: ['japandi'] }).expect(400);
    // 3. Another member's write changes only their own rows.
    await put(other.token, { rooms: ['bathroom', 'study'], styles: ['contemporary'] }).expect(200);
    expect(await mine()).toEqual(before);
    // 4. Another member's reset removes only their own rows.
    await reset(other.token).expect((r) => expect(r.status).toBeLessThan(300));
    expect(await mine()).toEqual(before);
    expect(await chosen(home.userId)).toBe(3);
    expect(await chosen(other.userId)).toBe(0);
    // 5. Signed out: nothing can be read, written or reset.
    await request(server()).get('/api/v1/studio/preferences/taste').expect(401);
    await request(server()).put('/api/v1/studio/preferences/taste').send({}).expect(401);
    await request(server()).delete('/api/v1/studio/preferences/taste').expect(401);
    expect(await mine()).toEqual(before);
  });

  it('a skip stores no picks and brings the weekly card; dismiss hides it for good (FR-7)', async () => {
    const skipped = TasteView.parse(
      (
        await put(other.token, {
          onboarding: 'skipped',
          rooms: ['kitchen', 'living', 'dining'],
        }).expect(200)
      ).body,
    );
    expect(await chosen(other.userId)).toBe(0);
    expect(skipped.taste.show_card).toBe(true);
    await put(other.token, { card_shown: true }).expect(200);
    expect((await view(other.token)).taste.show_card).toBe(false);
    await h.db.sql`UPDATE member_discovery_prefs SET card_shown_at = now() - interval '8 days'
                    WHERE user_id = ${other.userId}`;
    expect((await view(other.token)).taste.show_card).toBe(true);
    await put(other.token, { dismiss_card: true }).expect(200);
    expect((await view(other.token)).taste.show_card).toBe(false);
  });

  it('lists and undoes See fewer answers, then reset hard-deletes every chosen row (AC-3)', async () => {
    await h.db.sql`INSERT INTO user_interests (user_id, axis, key, weight, source) VALUES
      (${home.userId}, 'material', 'teak-test', 1, 'chosen'),
      (${home.userId}, 'style', 'contemporary', -1, 'like'),
      (${home.userId}, 'room', 'kitchen', -1, 'like')`;
    expect((await view(home.token)).taste.see_fewer).toEqual({
      styles: ['contemporary'],
      rooms: ['kitchen'],
    });
    const undone = TasteView.parse(
      (await put(home.token, { undo_see_fewer: { rooms: ['kitchen'] } }).expect(200)).body,
    );
    expect(undone.taste.see_fewer).toEqual({ styles: ['contemporary'], rooms: [] });

    const after = TasteView.parse((await reset(home.token).expect(200)).body);
    expect(after.taste).toMatchObject({
      rooms: [],
      styles: [],
      city_slug: null,
      budget_band: null,
      onboarding: 'skipped',
      show_card: true,
      see_fewer: { styles: [], rooms: [] },
    });
    const [left] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM user_interests
       WHERE user_id = ${home.userId} AND (source = 'chosen' OR weight < 0)`;
    expect(left!.n).toBe(0);
    const [prefs] = await h.db.sql<{ city_slug: string | null; budget_band: string | null }[]>`
      SELECT city_slug, budget_band FROM member_discovery_prefs WHERE user_id = ${home.userId}`;
    expect(prefs).toEqual({ city_slug: null, budget_band: null });
  });

  it('a professional picks trades instead of a budget (FR-5)', async () => {
    const [cat] = await h.db.sql<{ slug: string }[]>`
      UPDATE categories SET status = 'active'
       WHERE id = (SELECT id FROM categories ORDER BY sort_order LIMIT 1) RETURNING slug`;
    const v = TasteView.parse(
      (
        await put(other.token, {
          role: 'professional',
          trades: [cat!.slug],
          rooms: ['kitchen', 'living'],
          styles: ['japandi'],
          onboarding: 'done',
        }).expect(200)
      ).body,
    );
    expect(v.taste).toMatchObject({ role: 'professional', trades: [cat!.slug] });
    await put(other.token, { trades: ['no-such-trade'] }).expect(400);
  });
});
