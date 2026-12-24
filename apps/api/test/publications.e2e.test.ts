import { randomUUID } from 'node:crypto';
import { BoardDetail, Publication, PublicPublication } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PT-08 publishing with rights, part 1: ticked items only, the rights statement, a withdraw that
 * hides at once, one neutral 404 for everything that is not live, and the proof that stays.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let owner: Member;
let other: Member;

const API = '/api/v1';
const as = (m: 'get' | 'post', path: string, who: Member = owner) =>
  request(k.server())[m](`${API}${path}`).set(bearer(who.token));
const overrides = (o: Record<string, boolean>) => h.db.sql`
  INSERT INTO settings (key, value) VALUES ('features.flags', ${JSON.stringify({ overrides: o })}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
const ON = { collections: true, mvx_publish_v2: true, mvx_member_publish: true };
const STATEMENT = 'member-board-1';

async function board(name: string, who: Member = owner): Promise<string> {
  const res = await as('post', '/boards', who).set('Idempotency-Key', randomUUID()).send({ name });
  return BoardDetail.parse(res.body).id;
}
async function note(boardId: string, text: string, who: Member = owner): Promise<string> {
  const res = await as('post', `/boards/${boardId}/items`, who)
    .set('Idempotency-Key', randomUUID())
    .send({ kind: 'note', note_text: text });
  expect(res.status).toBeLessThan(300);
  return (res.body as { item: { id: string } }).item.id;
}
async function boardWith(
  count: number,
  name = 'Kitchen ideas',
): Promise<{ id: string; items: string[] }> {
  const id = await board(name);
  const items: string[] = [];
  for (let i = 0; i < count; i++)
    items.push(await note(id, `Note ${i} ${randomUUID().slice(0, 4)}`));
  return { id, items };
}
const publish = (
  boardId: string,
  items: string[],
  over: Record<string, unknown> = {},
  key = randomUUID(),
) =>
  as('post', '/publications')
    .set('Idempotency-Key', key)
    .send({
      kind: 'board',
      board_id: boardId,
      item_ids: items,
      statement_version: STATEMENT,
      statement_accepted: true,
      display_name: 'Asha K.',
      ...over,
    });

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  k = conversationKit(h, '9525');
  owner = await k.homeowner('Asha Kapoor', 'homeowner');
  other = await k.homeowner('Dev Khanna', 'homeowner');
  // Every case here publishes as the same owner: lift the daily cap (10) for this file.
  await h.db.sql`UPDATE settings SET value = value || '{"publications_per_day":1000}'::jsonb
                 WHERE key = 'limits.rate'`;
});
beforeEach(async () => {
  await overrides(ON);
});
afterAll(async () => {
  await overrides({});
  await h?.close();
});

describe('publishing with rights (PT-08)', () => {
  it('every route answers 404 while either switch is off', async () => {
    const b = await boardWith(3);
    for (const off of ['mvx_publish_v2', 'mvx_member_publish']) {
      await overrides({ ...ON, [off]: false });
      await publish(b.id, b.items).expect(404);
      await as('get', '/publications').expect(404);
      await as('get', `/publications/${randomUUID()}/public`).expect(404);
    }
  });

  it('publishes only the ticked items and the public page shows them and a display name only', async () => {
    const b = await boardWith(4);
    const ticked = b.items.slice(0, 3);
    const res = await publish(b.id, ticked).expect(201);
    const pub = Publication.parse(res.body);
    expect(pub.item_count).toBe(3);
    expect(pub.item_id).toBe(b.id);
    expect(pub.status).toBe('published');
    const page = PublicPublication.parse(
      (await request(k.server()).get(`${API}/publications/${pub.id}/public`).expect(200)).body,
    );
    expect(page.items).toHaveLength(3);
    expect(page.display_name).toBe('Asha K.');
    const text = JSON.stringify(page);
    expect(text).not.toContain(owner.userId);
    expect(text).not.toContain('Asha Kapoor');
  });

  it('the same Idempotency-Key answers the same publication, once', async () => {
    const b = await boardWith(3);
    const key = randomUUID();
    const first = Publication.parse((await publish(b.id, b.items, {}, key).expect(201)).body);
    // PT-08 AC-7: five replays, one publication.
    for (let i = 0; i < 5; i++) {
      const again = await publish(b.id, b.items, {}, key);
      expect(again.status).toBe(201);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(Publication.parse(again.body).id).toBe(first.id);
    }
    const [row] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM publications WHERE item_id = ${b.id}`;
    expect(row?.n).toBe(1);
  });

  it('needs the statement, three items and a clean display name; refuses other kinds item by item', async () => {
    const b = await boardWith(3);
    await publish(b.id, b.items, { statement_accepted: false }).expect(400);
    await publish(b.id, b.items, { statement_version: 'old-1' }).expect(400);
    await publish(b.id, b.items, { display_name: 'asha@example.com' }).expect(400);
    await publish(b.id, b.items, { display_name: '9715500123' }).expect(400);
    const few = await publish(b.id, b.items.slice(0, 2)).expect(422);
    expect(few.body.error.code).toBe('CANNOT_PUBLISH');
    // Another member's board and a forged item id read the same refusals, never the other's data.
    await publish(b.id, b.items, {}, randomUUID()).expect(201);
    const mine = await boardWith(3, 'Mine');
    const theirs = await board('Theirs', other);
    const theirNote = await note(theirs, 'Their private note', other);
    const forged = await publish(mine.id, [...mine.items.slice(0, 2), theirNote]).expect(422);
    expect(JSON.stringify(forged.body)).toContain('not_on_board');
    expect(JSON.stringify(forged.body)).not.toContain('Their private note');
    await publish(theirs, [theirNote]).expect(404);
  });

  it('a second live publication of the same board is refused', async () => {
    const b = await boardWith(3);
    await publish(b.id, b.items).expect(201);
    const dup = await publish(b.id, b.items).expect(422);
    expect(JSON.stringify(dup.body)).toContain('already_published');
  });

  it('withdraw hides the page at once, keeps the proof, and repeats safely', async () => {
    const b = await boardWith(3);
    const pub = Publication.parse((await publish(b.id, b.items).expect(201)).body);
    await as('post', `/publications/${pub.id}/withdraw`, other).expect(404);
    const out = Publication.parse(
      (await as('post', `/publications/${pub.id}/withdraw`).expect(200)).body,
    );
    expect(out.status).toBe('withdrawn');
    await as('post', `/publications/${pub.id}/withdraw`).expect(200);
    await request(k.server()).get(`${API}/publications/${pub.id}/public`).expect(404);
    const events = await h.db.sql<{ kind: string }[]>`
      SELECT kind FROM publication_events WHERE publication_id = ${pub.id} ORDER BY at, kind`;
    expect(events.map((e) => e.kind).sort()).toEqual(['published', 'withdrawn']);
    await expect(
      h.db.sql`UPDATE publication_events SET kind = 'held' WHERE publication_id = ${pub.id}`,
    ).rejects.toThrow();
    // A withdrawn board can be published again as a new publication.
    await publish(b.id, b.items).expect(201);
  });

  it('a deleted board or unknown id reads the same 404 as a withdrawn page', async () => {
    const b = await boardWith(3);
    const pub = Publication.parse((await publish(b.id, b.items).expect(201)).body);
    await h.db.sql`UPDATE boards SET deleted_at = now() WHERE id = ${b.id}`;
    await request(k.server()).get(`${API}/publications/${pub.id}/public`).expect(404);
    await request(k.server()).get(`${API}/publications/${randomUUID()}/public`).expect(404);
    await request(k.server()).get(`${API}/publications/not-a-uuid/public`).expect(404);
  });

  it('only the owner lists and reads a publication', async () => {
    const b = await boardWith(3);
    const pub = Publication.parse((await publish(b.id, b.items).expect(201)).body);
    await as('get', `/publications/${pub.id}`).expect(200);
    await as('get', `/publications/${pub.id}`, other).expect(404);
    const mine = (await as('get', '/publications').expect(200)).body as { data: { id: string }[] };
    expect(mine.data.map((p) => p.id)).toContain(pub.id);
    const theirs = (await as('get', '/publications', other).expect(200)).body as {
      data: unknown[];
    };
    expect(theirs.data).toEqual([]);
  });
});
