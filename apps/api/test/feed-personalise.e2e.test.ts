import { CanvasFeedList, FeedWhy, SeeFewerResult, type CanvasFeedItem } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { setWebSignin, webGet, webSignIn } from './web-member';

/**
 * PT-02 personalised Ideas feed with explained ranking, against the real database. Four projects
 * of 8 photos: Japandi living rooms (score 5), Minimal living rooms (3), Industrial kitchens (0)
 * and Industrial bedrooms (0). The member picks Living room, Dining room and Japandi. CM-1 (first
 * 20 tiles at least 70% match), FR-2 (every 5th tile different), CM-2 (a dismissed style never
 * returns in the next 50, even on a cursor issued before the tap), undo, cursor continuity, guests
 * and filtered feeds unchanged, the switch. TEST FIXTURES only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let member: { token: string; userId: string };
let bare: { token: string; userId: string };
const FEED = '/api/v1/canvas/feed';
const sets: Record<'japandi' | 'minimal' | 'kitchen' | 'bedroom', Set<string>> = {
  japandi: new Set(),
  minimal: new Set(),
  kitchen: new Set(),
  bedroom: new Set(),
};

const flag = (key: string, enabled: boolean) =>
  h.db.sql`INSERT INTO settings (key, value, description)
           VALUES (${key}, ${JSON.stringify({ enabled })}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const server = () => k.server();
const photoOf = (item: CanvasFeedItem) =>
  item.kind === 'idea' ? item.idea.id : item.design.idea.id;

async function walk(path: string, token?: string, from?: string | null): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = from ?? null;
  for (let i = 0; i < 40; i += 1) {
    const sep = path.includes('?') ? '&' : '?';
    const url = cursor ? `${path}${sep}cursor=${encodeURIComponent(cursor)}` : path;
    const req = request(server()).get(url);
    const res = token ? await req.set(bearer(token)) : await req;
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const page = CanvasFeedList.parse(res.body);
    ids.push(...page.data.map(photoOf));
    cursor = page.next_cursor;
    if (!cursor) break;
  }
  return ids;
}
const firstPage = async (token: string, limit = 20) => {
  const res = await request(server()).get(`${FEED}?limit=${limit}`).set(bearer(token)).expect(200);
  return CanvasFeedList.parse(res.body);
};
const why = (token: string, id: string) =>
  request(server()).get(`${FEED}/why/${id}`).set(bearer(token));
const seeFewer = (token: string, id: string, reason: string) =>
  request(server()).post(`/api/v1/ideas/${id}/see-fewer`).set(bearer(token)).send({ reason });
const undo = (token: string, id: string, reason: string) =>
  request(server()).delete(`/api/v1/ideas/${id}/see-fewer?reason=${reason}`).set(bearer(token));

async function project(name: string, style: string, room: string, day: string): Promise<string[]> {
  const pro = await k.verifiedPro(name);
  const p = await k.kit.published(pro.token, 8, `${name} work`);
  const ids = p.images.map((i) => i.id);
  await h.db
    .sql`UPDATE portfolio_projects SET published_at = ${day}::timestamptz WHERE id = ${p.id}`;
  await h.db
    .sql`UPDATE portfolio_images SET room_type = ${room}::room_type WHERE project_id = ${p.id}`;
  await h.db.sql`INSERT INTO portfolio_project_styles (project_id, style_id)
                 SELECT ${p.id}, id FROM styles WHERE slug = ${style}`;
  return ids;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 14 });
  k = conversationKit(h, '9238');
  await flag('features.canvas', true);
  await flag('features.studio', true);
  await flag('features.mvx_taste_onboarding', true);
  await flag('features.mvx_feed_personalise', true);
  await h.db
    .sql`UPDATE settings SET value = value || '{"thin_supply_min_per_room":0}' WHERE key = 'ideas.feed'`;
  await h.db
    .sql`UPDATE styles SET status = 'active' WHERE slug IN ('japandi', 'minimal', 'industrial')`;
  // Newest first in the published order: the non-matching work is the newest, so any lean to
  // the picks comes from the ranking, not from the dates.
  for (const id of await project('Pers Japandi', 'japandi', 'living', '2026-10-01T10:00:00Z'))
    sets.japandi.add(id);
  for (const id of await project('Pers Minimal', 'minimal', 'living', '2026-10-02T10:00:00Z'))
    sets.minimal.add(id);
  for (const id of await project('Pers Kitchen', 'industrial', 'kitchen', '2026-10-09T10:00:00Z'))
    sets.kitchen.add(id);
  for (const id of await project('Pers Bedroom', 'industrial', 'bedroom', '2026-10-08T10:00:00Z'))
    sets.bedroom.add(id);
  member = await k.homeowner('Pers Member', 'homeowner');
  bare = await k.homeowner('Pers Bare', 'homeowner');
  await h.db.sql`INSERT INTO user_interests (user_id, axis, key, weight, source) VALUES
    (${member.userId}, 'room', 'living', 1, 'chosen'),
    (${member.userId}, 'room', 'dining', 1, 'chosen'),
    (${member.userId}, 'style', 'japandi', 1, 'chosen')`;
});

afterAll(async () => {
  if (h) await flag('features.mvx_feed_personalise', false);
  await h?.close();
});

const matches = (id: string) => sets.japandi.has(id) || sets.minimal.has(id);

describe('PT-02 personalised feed', () => {
  it('leans the first 20 tiles to the picks (CM-1) with every 5th tile different (FR-2)', async () => {
    const page = await firstPage(member.token);
    const ids = page.data.map(photoOf);
    expect(ids).toHaveLength(20);
    expect(ids.filter(matches).length / ids.length).toBeGreaterThanOrEqual(0.7);
    for (const [i, id] of ids.entries()) {
      if ((i + 1) % 5 === 0) expect(matches(id), `slot ${i + 1}`).toBe(false);
    }
    // Japandi living rooms (5) lead, and come before Minimal living rooms (3).
    expect(sets.japandi.has(ids[0]!)).toBe(true);
    const last = (set: Set<string>) => Math.max(...ids.map((id, i) => (set.has(id) ? i : -1)));
    expect(last(sets.japandi)).toBeLessThan(last(sets.minimal));
  });

  it('pages through every tile once, with no repeats (cursor continuity)', async () => {
    const all = await walk(`${FEED}?limit=7`, member.token);
    expect(new Set(all).size).toBe(all.length);
    const ours = all.filter(
      (id) =>
        sets.japandi.has(id) ||
        sets.minimal.has(id) ||
        sets.kitchen.has(id) ||
        sets.bedroom.has(id),
    );
    expect(ours).toHaveLength(32);
  });

  it("still has different tiles when all the work is in the member's own city (FR-2)", async () => {
    const [place] = await h.db.sql<{ id: string; city: string }[]>`
      SELECT id, city_slug AS city FROM localities WHERE city_slug IS NOT NULL ORDER BY id LIMIT 1`;
    const images = [...Object.values(sets)].flatMap((ids) => [...ids]);
    const was = await h.db.sql<{ id: string; locality_id: string | null }[]>`
      SELECT id, locality_id FROM portfolio_projects
       WHERE id IN (SELECT project_id FROM portfolio_images WHERE id = ANY(${images}))`;
    await h.db.sql`UPDATE portfolio_projects SET locality_id = ${place!.id}
                    WHERE id = ANY(${was.map((p) => p.id)})`;
    await h.db.sql`INSERT INTO member_discovery_prefs (user_id, city_slug)
                   VALUES (${member.userId}, ${place!.city})`;
    try {
      const ids = (await firstPage(member.token)).data.map(photoOf);
      for (const [i, id] of ids.entries())
        expect(matches(id), `slot ${i + 1}`).toBe((i + 1) % 5 !== 0);
      const w = FeedWhy.parse((await why(member.token, ids[4]!).expect(200)).body);
      expect(w.reasons.map((r) => r.code)).toEqual(['different', 'city']);
      const all = await walk(`${FEED}?limit=7`, member.token);
      expect(new Set(all).size).toBe(all.length);
    } finally {
      await h.db.sql`DELETE FROM member_discovery_prefs WHERE user_id = ${member.userId}`;
      for (const p of was)
        await h.db
          .sql`UPDATE portfolio_projects SET locality_id = ${p.locality_id} WHERE id = ${p.id}`;
    }
  });

  it('takes the different tiles from the trending list first (FR-2)', async () => {
    // Two people opened the bedroom's last photo: by date it is far behind every kitchen photo.
    const hot = [...sets.bedroom].at(-1)!;
    const before = (await firstPage(member.token, 10)).data.map(photoOf);
    expect(before[4]).not.toBe(hot);
    await h.db.sql`UPDATE settings SET value = value || '{"min_people":2}'
                    WHERE key = 'ideas.trending'`;
    const a = await k.homeowner('Pers Looker A', 'homeowner');
    const b = await k.homeowner('Pers Looker B', 'homeowner');
    await h.db.sql`INSERT INTO idea_views (user_id, portfolio_image_id, viewed_at)
      VALUES (${a.userId}, ${hot}, now()), (${b.userId}, ${hot}, now())`;
    const ids = (await firstPage(member.token, 10)).data.map(photoOf);
    expect(ids[4]).toBe(hot);
    expect(matches(ids[9]!)).toBe(false);
    // Still every tile once across pages, with the counts in the cursor.
    const all = await walk(`${FEED}?limit=7`, member.token);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toContain(hot);
    await h.db.sql`DELETE FROM idea_views WHERE portfolio_image_id = ${hot}`;
  });

  it('keeps the published order for a guest, a member with no picks, personalise=0 and filters', async () => {
    const guest = await walk(`${FEED}?limit=50`);
    expect(await walk(`${FEED}?limit=50`, bare.token)).toEqual(guest);
    expect(await walk(`${FEED}?limit=50&personalise=0`, member.token)).toEqual(guest);
    const filteredGuest = await walk(`${FEED}?room=kitchen`);
    expect(await walk(`${FEED}?room=kitchen`, member.token)).toEqual(filteredGuest);
  });

  it('gives the website the same order, with the web session cookie (FR-1)', async () => {
    await setWebSignin(h, true);
    try {
      const web = await webSignIn(h, '9238700001');
      await h.db.sql`
        INSERT INTO user_interests (user_id, axis, key, weight, source)
        SELECT ${web.userId}, axis, key, weight, source FROM user_interests
         WHERE user_id = ${member.userId}`;
      const res = await webGet(h, web, `${FEED}?limit=20`).expect(200);
      const onWeb = CanvasFeedList.parse(res.body).data.map(photoOf);
      expect(onWeb).toEqual((await firstPage(member.token)).data.map(photoOf));
      expect(sets.japandi.has(onWeb[0]!)).toBe(true);
    } finally {
      await setWebSignin(h, false);
    }
  });

  it("explains a tile from the member's own picks (FR-3, FR-9)", async () => {
    const japandiTile = [...sets.japandi][0]!;
    const w = FeedWhy.parse((await why(member.token, japandiTile).expect(200)).body);
    expect(w.personalised).toBe(true);
    expect(w.reasons.map((r) => r.code)).toEqual(['style', 'room']);
    expect(w.reasons[0]!.label).toBe('Because you like Japandi');
    expect(w.rule).toContain('No one pays to appear in Ideas');
    const other = FeedWhy.parse((await why(member.token, [...sets.kitchen][0]!).expect(200)).body);
    expect(other.reasons).toEqual([
      { code: 'different', value: null, label: 'Something different' },
    ]);
    const none = FeedWhy.parse((await why(bare.token, japandiTile).expect(200)).body);
    expect(none).toMatchObject({ personalised: false, reasons: [] });
    await why(member.token, '00000000-0000-4000-8000-000000000009').expect(404);
  });

  it('gives a Why line for every one of 20 sampled tiles (PT-02 AC-7)', async () => {
    const page = await firstPage(member.token, 20);
    expect(page.data).toHaveLength(20);
    for (const item of page.data) {
      const w = FeedWhy.parse((await why(member.token, photoOf(item)).expect(200)).body);
      expect(w.reasons.length, photoOf(item)).toBeGreaterThan(0);
      for (const reason of w.reasons) expect(reason.label.trim(), photoOf(item)).not.toBe('');
    }
  });

  it('shows a guest the same order as before personalisation existed (PT-02 AC-9)', async () => {
    await flag('features.mvx_feed_personalise', false);
    let before: string[];
    try {
      before = await walk(`${FEED}?limit=50`);
    } finally {
      await flag('features.mvx_feed_personalise', true);
    }
    expect(before.length).toBeGreaterThanOrEqual(32);
    expect(await walk(`${FEED}?limit=50`)).toEqual(before);
  });

  it('See fewer: Not my style leaves 0 Japandi tiles in the next 50, even on an old cursor (CM-2)', async () => {
    const before = await firstPage(member.token, 5);
    expect(before.next_cursor).not.toBeNull();
    const tapped = before.data.map(photoOf).find((id) => sets.japandi.has(id))!;
    const res = SeeFewerResult.parse(
      (await seeFewer(member.token, tapped, 'not_my_style').expect(200)).body,
    );
    expect(res).toMatchObject({ reason: 'not_my_style', styles: ['japandi'], hidden: true });
    const rest = await walk(`${FEED}?limit=10`, member.token, before.next_cursor);
    expect(rest.slice(0, 50).filter((id) => sets.japandi.has(id))).toEqual([]);
    const fresh = await walk(`${FEED}?limit=10`, member.token);
    expect(fresh.filter((id) => sets.japandi.has(id))).toEqual([]);
    // Undo (FR-5): the style and the tile come back.
    await undo(member.token, tapped, 'not_my_style').expect(204);
    const back = await walk(`${FEED}?limit=50`, member.token);
    expect(back.filter((id) => sets.japandi.has(id))).toHaveLength(8);
  });

  it('Wrong room and Already seen; a bad reason is 400; the rest are private to the member', async () => {
    const kitchenTile = [...sets.kitchen][0]!;
    await seeFewer(member.token, kitchenTile, 'swanky').expect(400);
    await seeFewer(member.token, kitchenTile, 'wrong_room').expect(200);
    const [neg] = await h.db.sql<{ weight: number }[]>`
      SELECT weight FROM user_interests
       WHERE user_id = ${member.userId} AND axis = 'room' AND key = 'kitchen' AND source = 'like'`;
    expect(neg?.weight).toBe(-1);
    const seen = [...sets.bedroom][0]!;
    await seeFewer(member.token, seen, 'already_seen').expect(200);
    const after = await walk(`${FEED}?limit=50`, member.token);
    expect(after.filter((id) => sets.kitchen.has(id))).toEqual([]);
    expect(after).not.toContain(seen);
    // Nothing leaks to another member's feed.
    const guest = await walk(`${FEED}?limit=50`);
    expect(guest.filter((id) => sets.kitchen.has(id))).toHaveLength(8);
    // Undoing Already seen brings the tile back and leaves the earlier Wrong room in place.
    await undo(member.token, seen, 'already_seen').expect(204);
    const [still] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM user_interests
       WHERE user_id = ${member.userId} AND axis = 'room' AND key = 'kitchen' AND weight < 0`;
    expect(still!.n).toBe(1);
    expect(await walk(`${FEED}?limit=50`, member.token)).toContain(seen);
    await undo(member.token, kitchenTile, 'wrong_room').expect(204);
  });

  it('a default-feed cursor continues the default feed (picks made or switch on mid-scroll)', async () => {
    const res = await request(server())
      .get(`${FEED}?limit=5&personalise=0`)
      .set(bearer(member.token))
      .expect(200);
    const first = CanvasFeedList.parse(res.body);
    const rest = await walk(`${FEED}?limit=10`, member.token, first.next_cursor);
    const guest = await walk(`${FEED}?limit=50`);
    expect([...first.data.map(photoOf), ...rest]).toEqual(guest);
  });

  it('is off with the switch: published order, Why and See fewer 404', async () => {
    await flag('features.mvx_feed_personalise', false);
    const guest = await walk(`${FEED}?limit=50`);
    expect(await walk(`${FEED}?limit=50`, member.token)).toEqual(guest);
    await why(member.token, [...sets.japandi][0]!).expect(404);
    await seeFewer(member.token, [...sets.japandi][0]!, 'already_seen').expect(404);
    await flag('features.mvx_feed_personalise', true);
  });
});
