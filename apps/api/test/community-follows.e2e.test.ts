import { randomUUID } from 'node:crypto';
import { FollowingPage, FollowState, HomesPage, HomeStoryState } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PT-09 homes, follow and Following: what is public, who may be followed, the 200 limit under
 * concurrent sends, blocks both ways, a suspended professional, no follower list or count in any
 * payload, and 404 on every route while the switch is off. TEST FIXTURES only.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
type Pro = Member & { proId: string };
let pro: Pro;
let pro2: Pro;
let member: Member;
let home1: string;
let home2: string;

const API = '/api/v1';
const COMMUNITY = `${API}/community`;
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`INSERT INTO settings (key, value, description)
           VALUES (${`features.${key}`}, ${JSON.stringify({ enabled })}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const get = (path: string, who?: Member) => {
  const r = request(k.server()).get(path);
  return who ? r.set(bearer(who.token)) : r;
};
const follow = (who: Member, id: string, kind = 'professional') =>
  request(k.server()).put(`${API}/follows/${kind}/${id}`).set(bearer(who.token));
const unfollow = (who: Member, id: string, kind = 'professional') =>
  request(k.server()).delete(`${API}/follows/${kind}/${id}`).set(bearer(who.token));
const homes = async (query = '', who?: Member) =>
  HomesPage.parse((await get(`${COMMUNITY}/homes${query}`, who).expect(200)).body);
const following = async (who: Member, query = '') =>
  FollowingPage.parse((await get(`${COMMUNITY}/following${query}`, who).expect(200)).body);
const block = (a: string, b: string) =>
  h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${a}, ${b})`;
const unblock = () => h.db.sql`DELETE FROM blocks`;
const suspend = (userId: string, on: boolean) =>
  on
    ? h.db
        .sql`UPDATE users SET status = 'suspended', suspended_at = now(), suspension_reason_code = 'abuse'
                WHERE id = ${userId}`
    : h.db
        .sql`UPDATE users SET status = 'active', suspended_at = NULL, suspension_reason_code = NULL
                WHERE id = ${userId}`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  k = conversationKit(h, '9717');
  pro = await k.verifiedPro('Meera Shah');
  pro2 = await k.verifiedPro('Nikhil Rao');
  home1 = (await k.kit.published(pro.token, 2, 'Quiet flat')).id;
  home2 = (await k.kit.published(pro2.token, 1, 'Corner house')).id;
  await h.db
    .sql`UPDATE portfolio_projects SET published_at = '2026-10-01T10:00:00Z', room_type = 'living',
                   locality_id = (SELECT id FROM localities WHERE active ORDER BY slug LIMIT 1)
                 WHERE id = ${home1}`;
  await h.db
    .sql`UPDATE portfolio_projects SET published_at = '2026-10-02T10:00:00Z', room_type = 'kitchen'
                 WHERE id = ${home2}`;
  await h.db.sql`UPDATE styles SET status = 'active' WHERE slug = 'japandi'`;
  await h.db.sql`INSERT INTO portfolio_project_styles (project_id, style_id)
                 SELECT ${home1}, id FROM styles WHERE slug = 'japandi'`;
  member = await k.homeowner('Asha Rao', 'homeowner');
});
beforeEach(async () => {
  await h.valkey.flushdb();
  await setFlag('mvx_community_follows', true);
  await setFlag('mvx_photo_questions', false);
  await setFlag('mvx_publish_v2', false);
  await setFlag('mvx_member_publish', false);
  await h.db.sql`DELETE FROM follows`;
});
afterAll(async () => {
  await h?.close();
});

describe('PT-09 switch', () => {
  it('answers 404 on every route while the switch is off', async () => {
    await setFlag('mvx_community_follows', false);
    await get(`${COMMUNITY}/homes`).expect(404);
    await get(`${COMMUNITY}/homes/${home1}`).expect(404);
    await get(`${COMMUNITY}/following`, member).expect(404);
    await follow(member, pro.proId).expect(404);
    await unfollow(member, pro.proId).expect(404);
  });
});

describe('PT-09 homes', () => {
  it('shows a guest the published homes, newest first, page by page', async () => {
    const all = await homes();
    expect(all.data.map((s) => s.project_id)).toEqual([home2, home1]);
    expect(all.data[1]).toMatchObject({ title: 'Quiet flat', photo_count: 2, room_type: 'living' });
    const first = await homes('?limit=1');
    expect(first.data.map((s) => s.project_id)).toEqual([home2]);
    const second = await homes(`?limit=1&cursor=${encodeURIComponent(first.next_cursor!)}`);
    expect(second.data.map((s) => s.project_id)).toEqual([home1]);
    expect(second.next_cursor).toBeNull();
  });

  it('filters by city, room and style, and a cursor belongs to its own filters', async () => {
    const [place] = await h.db.sql<{ city: string }[]>`
      SELECT l.city_slug AS city FROM portfolio_projects p JOIN localities l ON l.id = p.locality_id
       WHERE p.id = ${home1}`;
    for (const query of [`city=${place!.city}`, 'room=living', 'style=japandi']) {
      expect(
        (await homes(`?${query}`)).data.map((s) => s.project_id),
        query,
      ).toEqual([home1]);
    }
    expect((await homes('?room=bathroom')).data).toEqual([]);
    const { next_cursor } = await homes('?limit=1');
    const res = await get(
      `${COMMUNITY}/homes?room=living&cursor=${encodeURIComponent(next_cursor!)}`,
    );
    expect(res.status).toBe(400);
  });

  it('gives the caller their own follow state on a home, and no ask while questions are off', async () => {
    const guest = HomeStoryState.parse((await get(`${COMMUNITY}/homes/${home1}`).expect(200)).body);
    expect(guest).toMatchObject({ following: false, can_follow: true, ask: 'none' });
    await follow(member, pro.proId).expect(200);
    await setFlag('mvx_photo_questions', true);
    const mine = await get(`${COMMUNITY}/homes/${home1}`, member).expect(200);
    expect(HomeStoryState.parse(mine.body)).toMatchObject({ following: true, ask: 'ask' });
    const own = await get(`${COMMUNITY}/homes/${home1}`, pro).expect(200);
    expect(HomeStoryState.parse(own.body)).toMatchObject({ can_follow: false, ask: 'none' });
    await get(`${COMMUNITY}/homes/${randomUUID()}`).expect(404);
  });
});

describe('PT-09 follow', () => {
  it('follows once however often it is sent, lists it, and unfollows without complaint', async () => {
    const state = FollowState.parse((await follow(member, pro.proId).expect(200)).body);
    expect(state).toEqual({ kind: 'professional', id: pro.proId, following: true });
    await follow(member, pro.proId).expect(200);
    const page = await following(member);
    expect(page.professionals.map((p) => p.id)).toEqual([pro.proId]);
    expect(page.data.map((s) => s.project_id)).toEqual([home1]);
    await unfollow(member, pro.proId).expect(204);
    await unfollow(member, pro.proId).expect(204);
    expect(await following(member)).toEqual({
      data: [],
      next_cursor: null,
      professionals: [],
      boards: [],
    });
  });

  it('needs a signed-in member', async () => {
    await request(k.server()).put(`${API}/follows/professional/${pro.proId}`).expect(401);
    await get(`${COMMUNITY}/following`).expect(401);
  });

  it('refuses oneself, an unknown kind or id, and an unverified professional', async () => {
    expect(errorOf((await follow(pro, pro.proId)).body).code).toBe('SELF_TARGET');
    await follow(member, randomUUID()).expect(404);
    await follow(member, pro.proId, 'homeowner').expect(404);
    const plain = await k.kit.professional('Not Checked');
    await follow(member, plain.proId).expect(404);
  });

  it('refuses a board while members may not publish, and takes only a public one when they may', async () => {
    const [board] = await h.db.sql<{ id: string }[]>`
      INSERT INTO boards (owner_user_id, name) VALUES (${pro2.userId}, 'Brass and oak') RETURNING id`;
    const [pub] = await h.db.sql<{ id: string }[]>`
      INSERT INTO publications (item_kind, item_id, owner_user_id, title, display_name,
                                statement_version, content_sha256)
      VALUES ('board', ${board!.id}, ${pro2.userId}, 'Brass and oak', 'Nikhil R.', 'member-board-1',
              ${'a'.repeat(64)}) RETURNING id`;
    await follow(member, pub!.id, 'board').expect(404);
    // Publishing needs its parents on too; the member switch alone still decides here.
    await h.db.sql`INSERT INTO settings (key, value)
                   VALUES ('features.flags', '{"overrides":{"collections":true}}'::jsonb)
                   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    await setFlag('mvx_publish_v2', true);
    await follow(member, pub!.id, 'board').expect(404);

    await setFlag('mvx_member_publish', true);
    await follow(member, board!.id, 'board').expect(404); // the private board's own id
    await follow(member, pub!.id, 'board').expect(200);
    expect((await following(member)).boards.map((b) => b.title)).toEqual(['Brass and oak']);
    // Switched off again, or withdrawn: it is gone from Following.
    await setFlag('mvx_member_publish', false);
    expect((await following(member)).boards).toEqual([]);
    await setFlag('mvx_member_publish', true);
    await h.db.sql`UPDATE boards SET deleted_at = now() WHERE id = ${board!.id}`;
    expect((await following(member)).boards).toEqual([]);
    await unfollow(member, pub!.id, 'board').expect(204);
    await follow(member, pub!.id, 'board').expect(404);
  });

  it('stops at 200 follows, also when ten arrive together', async () => {
    const targets: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      targets.push((await k.verifiedPro(`Many ${'ABCDEFGHIJ'[i]}`)).proId);
    }
    // Several rounds, so a missing lock cannot pass by lucky timing.
    for (let round = 0; round < 5; round += 1) {
      await h.valkey.flushdb();
      await h.db.sql`DELETE FROM follows`;
      await h.db.sql`INSERT INTO follows (follower_user_id, target_kind, target_id)
                     SELECT ${member.userId}, 'professional', gen_random_uuid() FROM generate_series(1, 199)`;
      const sent = await Promise.all(targets.map((id) => follow(member, id)));
      expect(sent.filter((r) => r.status === 200)).toHaveLength(1);
      const refused = sent.filter((r) => r.status !== 200);
      expect(new Set(refused.map((r) => errorOf(r.body).code))).toEqual(
        new Set(['FOLLOW_LIMIT_REACHED']),
      );
      const [n] = await h.db.sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM follows WHERE follower_user_id = ${member.userId}`;
      expect(n!.n).toBe(200);
    }
  });
});

describe('PT-09 privacy of a follow', () => {
  it('tells the professional nothing: no notice, no name, no count, in any payload (AC-1)', async () => {
    await follow(member, pro.proId).expect(200);
    const [row] = await h.db.sql<{ slug: string }[]>`
      SELECT slug FROM professionals WHERE id = ${pro.proId}`;
    const paths: [string, Member | undefined][] = [
      [`${COMMUNITY}/homes`, pro],
      [`${COMMUNITY}/homes`, undefined],
      [`${COMMUNITY}/homes/${home1}`, pro],
      [`${COMMUNITY}/homes/${home1}`, undefined],
      [`${COMMUNITY}/following`, pro],
      [`${COMMUNITY}/following`, member],
      [`${API}/professionals/me`, pro],
      [`${API}/professionals/${row!.slug}`, pro],
      [`${API}/professionals/${row!.slug}`, undefined],
      [`${API}/portfolio-projects/${home1}`, pro],
      [`${API}/notifications`, pro],
    ];
    for (const [path, who] of paths) {
      const res = await get(path, who).expect(200);
      const text = JSON.stringify(res.body);
      expect(text, path).not.toMatch(/follower|follow_count|follows_count|followed_by/i);
      expect(text, path).not.toContain(member.userId);
      expect(text, path).not.toContain('Asha');
    }
    const [told] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM notifications WHERE user_id = ${pro.userId}`;
    expect(told!.n).toBe(0);
  });
});

describe('PT-09 blocks and hidden professionals', () => {
  it('a block either way hides the homes, the follow and the target', async () => {
    await follow(member, pro.proId).expect(200);
    for (const [a, b] of [
      [member.userId, pro.userId],
      [pro.userId, member.userId],
    ] as const) {
      await block(a, b);
      expect((await homes('', member)).data.map((s) => s.project_id)).toEqual([home2]);
      await get(`${COMMUNITY}/homes/${home1}`, member).expect(404);
      const page = await following(member);
      expect([page.data, page.professionals]).toEqual([[], []]);
      await follow(member, pro.proId).expect(404);
      await unblock();
    }
  });

  it('a suspended professional loses the story and the follow, which can still be undone', async () => {
    await follow(member, pro.proId).expect(200);
    await suspend(pro.userId, true);
    try {
      expect((await homes()).data.map((s) => s.project_id)).toEqual([home2]);
      await get(`${COMMUNITY}/homes/${home1}`).expect(404);
      const page = await following(member);
      expect([page.data, page.professionals]).toEqual([[], []]);
      await follow(member, pro.proId).expect(404);
      await unfollow(member, pro.proId).expect(204);
    } finally {
      await suspend(pro.userId, false);
    }
  });
});

describe('PT-09 in the personalised feed', () => {
  it('lifts a followed professional only while follows are on, and says why', async () => {
    await setFlag('canvas', true);
    await setFlag('studio', true);
    await setFlag('mvx_taste_onboarding', true);
    await setFlag('mvx_feed_personalise', true);
    await h.db.sql`UPDATE settings SET value = value || '{"thin_supply_min_per_room":0}'
                   WHERE key = 'ideas.feed'`;
    // A pick that matches neither home, so only the follow can move anything.
    await h.db.sql`INSERT INTO user_interests (user_id, axis, key, weight, source)
                   VALUES (${member.userId}, 'room', 'dining', 1, 'chosen')`;
    await follow(member, pro.proId).expect(200);
    const [img] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM portfolio_images WHERE project_id = ${home1} ORDER BY sort_order LIMIT 1`;
    const first = async () => {
      const res = await get(`${API}/canvas/feed?limit=5`, member).expect(200);
      const [item] = (
        res.body as {
          data: { kind: string; idea?: { id: string }; design?: { idea: { id: string } } }[];
        }
      ).data;
      const id = item!.kind === 'idea' ? item!.idea!.id : item!.design!.idea.id;
      const [p] = await h.db.sql<{ project_id: string }[]>`
        SELECT project_id FROM portfolio_images WHERE id = ${id}`;
      return p!.project_id;
    };
    const why = async () =>
      JSON.stringify((await get(`${API}/canvas/feed/why/${img!.id}`, member).expect(200)).body);
    expect(await first()).toBe(home1);
    expect(await why()).toContain('From a professional you follow');
    await setFlag('mvx_community_follows', false);
    expect(await first()).toBe(home2);
    expect(await why()).not.toContain('you follow');
  });
});
