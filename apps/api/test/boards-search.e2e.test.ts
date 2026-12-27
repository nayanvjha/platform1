import { randomUUID } from 'node:crypto';
import { BoardDetail, BoardSections, BoardsSearchResult } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/** PT-06 FR-8 `POST /boards/search`: one search over the boards a member may open. TEST FIXTURES. */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let me: Member;
let friend: Member;
let stranger: Member;
let photo: string;

const BOARDS = '/api/v1/boards';
const call = (m: 'get' | 'post' | 'patch' | 'put', path: string, who: Member = me) =>
  request(k.server())[m](`${BOARDS}${path}`).set(bearer(who.token));
const set = (key: string, value: object) => h.db.sql`
  INSERT INTO settings (key, value) VALUES (${key}, ${JSON.stringify(value)}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
const ON = {
  inspiration_feed: true,
  collections: true,
  smc_board_sections: true,
  mvx_board_collab: true,
  smc_nl_search: true,
  mvx_search_v2: true,
};
const flags = (o: Record<string, boolean>) => set('features.flags', { overrides: o });
const board = async (name: string, who: Member = me) =>
  BoardDetail.parse(
    (await call('post', '', who).set('Idempotency-Key', randomUUID()).send({ name })).body,
  ).id;
async function add(boardId: string, body: object, who: Member = me): Promise<string> {
  const res = await call('post', `/${boardId}/items`, who)
    .set('Idempotency-Key', randomUUID())
    .send(body);
  expect([res.status, res.body]).toEqual([201, expect.anything()]);
  return (res.body as { item: { id: string } }).item.id;
}
const note = (note_text: string) => ({ kind: 'note', note_text });
const search = async (q: string, who: Member = me) =>
  BoardsSearchResult.parse((await call('post', '/search', who).send({ q }).expect(200)).body).data;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9471');
  me = await k.homeowner('Asha Iyer', 'homeowner');
  friend = await k.homeowner('Ravi Iyer', 'homeowner');
  stranger = await k.homeowner('Dev Khanna', 'homeowner');
  const pro = await k.verifiedPro('Studio Kiran');
  photo = (await k.kit.published(pro.token, 1, 'Courtyard villa')).images[0]!.id;
});
beforeEach(async () => {
  await flags(ON);
});
afterAll(async () => {
  await flags({});
  await h?.close();
});

describe('POST /boards/search (PT-06 FR-8)', () => {
  it('finds items across boards by note, source title, section and what was liked', async () => {
    const flat = await board('Our flat');
    const villa = await board('Weekend place');
    const teak = await add(flat, note('Teak swing by the window'));
    const saved = await add(villa, { kind: 'idea', portfolio_image_id: photo });
    await call('patch', `/${villa}/items/${saved}`)
      .send({ liked_aspects: ['lighting'], item_note: 'The jali throws lovely shadows' })
      .expect(200);
    const made = await call('post', `/${flat}/sections`).send({ name: 'Balcony' }).expect(200);
    const balcony = BoardSections.parse(made.body).sections[0]!.id;
    await call('post', `/${flat}/items/move`)
      .send({ item_ids: [teak], section_id: balcony })
      .expect(200);

    const one = async (q: string) => {
      const data = await search(q);
      expect(data.map((b) => b.items.length)).toEqual([1]);
      return { board: data[0]!.board_id, ...data[0]!.items[0]! };
    };
    expect(await one('teak')).toEqual({
      board: flat,
      item_id: teak,
      kind: 'note',
      matched: 'note',
      text: 'Teak swing by the window',
    });
    expect(await one('balcony')).toMatchObject({ item_id: teak, matched: 'section' });
    expect(await one('courtyard')).toMatchObject({
      board: villa,
      item_id: saved,
      matched: 'title',
      text: 'Courtyard villa',
    });
    expect(await one('jali')).toMatchObject({ item_id: saved, matched: 'note' });
    expect(await one('lighting')).toMatchObject({ matched: 'liked', text: 'Lighting' });
    // A board by its own name, and a letter that is not a wildcard.
    expect(await search('weekend')).toEqual([
      {
        board_id: villa,
        board_name: 'Weekend place',
        shared: false,
        name_matched: true,
        total_items: 0,
        items: [],
      },
    ]);
    expect(await search('%%')).toEqual([]);
  });

  it('shows at most three items of a board and says how many there are', async () => {
    const b = await board('Tiles');
    for (let i = 1; i <= 5; i += 1) await add(b, note(`Terrazzo sample ${i}`));
    const [found] = await search('terrazzo');
    expect([found?.items.length, found?.total_items]).toEqual([3, 5]);
  });

  it("reads a shared board without the owner's private words, and never a stranger's", async () => {
    const b = await board('Shared home');
    await add(b, note('Rattan lamp'));
    const saved = await add(b, { kind: 'idea', portfolio_image_id: photo });
    await call('patch', `/${b}/items/${saved}`)
      .send({ item_note: 'Rattan reminds me of nani', liked_aspects: ['storage'] })
      .expect(200);
    const [u] = await h.db.sql<{ phone: string }[]>`
      SELECT phone FROM users WHERE id = ${friend.userId}`;
    await call('post', `/${b}/members`).send({ phone: u!.phone, role: 'viewer' }).expect(200);
    // Invited is not yet a member.
    expect(await search('rattan', friend)).toEqual([]);
    const [m] = await h.db.sql<{ n: number }[]>`
      UPDATE board_members SET status = 'active', accepted_at = now() WHERE board_id = ${b} AND user_id = ${friend.userId}
      RETURNING 1 AS n`;
    expect(m?.n).toBe(1);
    const seen = await search('rattan', friend);
    expect(seen).toMatchObject([
      { board_id: b, shared: true, total_items: 1, items: [{ text: 'Rattan lamp' }] },
    ]);
    expect(await search('storage', friend)).toEqual([]);
    expect(await search('rattan', stranger)).toEqual([]);
    // A block either way closes the board to them, and lifting it opens it again (SAFETY-003).
    for (const [from, to] of [
      [me.userId, friend.userId],
      [friend.userId, me.userId],
    ]) {
      await h.db
        .sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${from!}, ${to!})`;
      expect(await search('rattan', friend)).toEqual([]);
      expect(await search('shared', friend)).toEqual([]);
      await h.db
        .sql`DELETE FROM blocks WHERE blocker_user_id = ${from!} AND blocked_user_id = ${to!}`;
    }
    expect(await search('rattan', friend)).toEqual(seen);
    // With collaboration off, a shared board is not read.
    await flags({ ...ON, mvx_board_collab: false });
    expect(await search('rattan', friend)).toEqual([]);
  });

  it('refuses one letter and no session, and hides behind its switch', async () => {
    await call('post', '/search').send({ q: 'a' }).expect(400);
    await request(k.server()).post(`${BOARDS}/search`).send({ q: 'teak' }).expect(401);
    await flags({ ...ON, mvx_search_v2: false });
    await call('post', '/search').send({ q: 'teak' }).expect(404);
  });
});
