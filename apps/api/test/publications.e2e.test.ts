import { randomUUID } from 'node:crypto';
import {
  BoardDetail,
  IdeaList,
  Publication,
  PublicationList,
  PublicPublication,
  PublishedConceptList,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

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
const as = (m: 'get' | 'post' | 'put', path: string, who: Member = owner) =>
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

describe('the owner edits a published board (PT-08 FR-8)', () => {
  // The board write limit counts across this whole file.
  beforeEach(async () => {
    await h.valkey.flushdb();
  });
  const edit = (
    id: string,
    items: string[],
    over: Record<string, unknown> = {},
    key = randomUUID(),
    who: Member = owner,
  ) =>
    as('put', `/publications/${id}/items`, who)
      .set('Idempotency-Key', key)
      .send({
        item_ids: items,
        statement_version: STATEMENT,
        statement_accepted: true,
        display_name: 'Asha K.',
        ...over,
      });
  const page = async (id: string) =>
    PublicPublication.parse(
      (await request(k.server()).get(`${API}/publications/${id}/public`).expect(200)).body,
    );
  const proofs = (id: string) => h.db.sql<
    {
      revision: number;
      display_name: string;
      content_sha256: string;
      items: { ref: string }[];
      actor_user_id: string;
    }[]
  >`
    SELECT revision, display_name, content_sha256, items, actor_user_id
      FROM publication_proofs WHERE publication_id = ${id} ORDER BY revision`;

  it('keeps the link, shows the new items, and keeps the proof of what was shown before', async () => {
    const b = await boardWith(5);
    const pub = Publication.parse((await publish(b.id, b.items.slice(0, 3)).expect(201)).body);
    const before = await proofs(pub.id);
    expect(before).toHaveLength(1);
    expect(before[0]!.items.map((i) => i.ref)).toEqual(b.items.slice(0, 3));

    const key = randomUUID();
    const next = b.items.slice(1, 5);
    const out = Publication.parse(
      (await edit(pub.id, next, { display_name: 'Asha' }, key).expect(200)).body,
    );
    expect(out).toMatchObject({
      id: pub.id,
      share_path: pub.share_path,
      status: 'published',
      item_count: 4,
      display_name: 'Asha',
    });
    expect((await page(pub.id)).items).toHaveLength(4);

    const after = await proofs(pub.id);
    expect(after.map((p) => p.revision)).toEqual([1, 2]);
    expect(after[0]).toEqual(before[0]);
    expect(after[1]!.items.map((i) => i.ref)).toEqual(next);
    expect(after[1]!.actor_user_id).toBe(owner.userId);
    expect(after[1]!.content_sha256).not.toBe(after[0]!.content_sha256);

    // The same key again changes nothing and writes no third proof.
    const replay = await edit(pub.id, next, { display_name: 'Asha' }, key).expect(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(await proofs(pub.id)).toHaveLength(2);
    // An old proof cannot be rewritten or removed.
    await expect(
      h.db
        .sql`UPDATE publication_proofs SET content_sha256 = ${'0'.repeat(64)} WHERE publication_id = ${pub.id}`,
    ).rejects.toThrow(/keeps every proof/);
    await expect(
      h.db.sql`DELETE FROM publication_proofs WHERE publication_id = ${pub.id}`,
    ).rejects.toThrow(/keeps every proof/);
  });

  it('asks for every item, the statement and the name again, and a refusal changes nothing', async () => {
    const b = await boardWith(4);
    const pub = Publication.parse((await publish(b.id, b.items).expect(201)).body);
    await edit(pub.id, b.items, { statement_accepted: false }).expect(400);
    await edit(pub.id, b.items, { statement_version: 'old-1' }).expect(400);
    await edit(pub.id, b.items, { display_name: '9715500123' }).expect(400);
    await edit(pub.id, b.items.slice(0, 2)).expect(422);
    const theirs = await board('Theirs', other);
    const theirNote = await note(theirs, 'Their private note', other);
    const forged = await edit(pub.id, [...b.items.slice(0, 2), theirNote]).expect(422);
    expect(JSON.stringify(forged.body)).toContain('not_on_board');
    await edit(pub.id, b.items, {}, randomUUID(), other).expect(404);
    expect((await page(pub.id)).items).toHaveLength(4);
    expect(await proofs(pub.id)).toHaveLength(1);
  });

  it('a withdrawn or held page is not edited back into view', async () => {
    const b = await boardWith(3);
    const gone = Publication.parse((await publish(b.id, b.items).expect(201)).body);
    await as('post', `/publications/${gone.id}/withdraw`).expect(200);
    const late = await edit(gone.id, b.items).expect(422);
    expect(JSON.stringify(late.body)).toContain('not_live');
    const pub = Publication.parse((await publish(b.id, b.items).expect(201)).body);
    await h.db.sql`UPDATE publications SET status = 'held' WHERE id = ${pub.id}`;
    const held = await edit(pub.id, b.items).expect(422);
    expect(JSON.stringify(held.body)).toContain('under_review');
    await request(k.server()).get(`${API}/publications/${pub.id}/public`).expect(404);
  });

  it('staff read a reported page as it was reported, not as it was changed afterwards', async () => {
    await h.db.sql`
      INSERT INTO settings (key, value) VALUES ('features.mvx_moderation_v2', '{"enabled":true}'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
    await overrides({ ...ON, mvx_moderation_v2: true });
    const b = await boardWith(3);
    const bad = await note(b.id, 'A line somebody reports');
    const pub = Publication.parse(
      (await publish(b.id, [...b.items, bad], {}, randomUUID()).expect(201)).body,
    );
    const { report_id } = (
      await as('post', '/reports', other)
        .set('Idempotency-Key', randomUUID())
        .send({ target_type: 'publication', target_id: pub.id, reason: 'spam' })
        .expect(201)
    ).body as { report_id: string };
    await edit(pub.id, b.items).expect(200);
    const ops = await staffSession(h, 'ops-edit@tatva.test', 'ops');
    const file = await request(k.server())
      .get(`${API}/admin/reports/${report_id}`)
      .set('Cookie', ops)
      .set('X-Access-Reason', 'Report%20review')
      .expect(200);
    const target = (file.body.target ?? file.body) as { items: string[] };
    expect(target.items).toHaveLength(4);
    expect(target.items).toContain('A line somebody reports');
  });

  it('a page an older build published gets its missing first proof before the edit', async () => {
    const b = await boardWith(4);
    const [old] = await h.db.sql<{ id: string }[]>`
      INSERT INTO publications (item_kind, item_id, owner_user_id, title, display_name,
                                statement_version, content_sha256)
      VALUES ('board', ${b.id}, ${owner.userId}, 'Kitchen ideas', 'Asha K.', ${STATEMENT}, ${'a'.repeat(64)})
      RETURNING id`;
    await h.db.sql`INSERT INTO publication_items (publication_id, item_ref, sort_order, content)
                   VALUES (${old!.id}, ${b.items[0]!}, 0, '{"kind":"note","text":"First"}'::jsonb)`;
    await edit(old!.id, b.items).expect(200);
    const kept = await proofs(old!.id);
    expect(kept.map((p) => [p.revision, p.items.length])).toEqual([
      [1, 1],
      [2, 4],
    ]);
    expect(kept[0]!.content_sha256).toBe('a'.repeat(64));
  });

  it('is 404 while either switch is off', async () => {
    const b = await boardWith(3);
    const pub = Publication.parse((await publish(b.id, b.items).expect(201)).body);
    for (const off of ['mvx_publish_v2', 'mvx_member_publish']) {
      await overrides({ ...ON, [off]: false });
      await edit(pub.id, b.items).expect(404);
    }
  });
});

describe('withdrawal, contact details and ineligible items (PT-08)', () => {
  let poster: Member;
  beforeAll(async () => {
    poster = await k.homeowner('Ira Menon', 'homeowner');
  });
  beforeEach(async () => {
    await h.valkey.flushdb();
  });

  const WORDS = {
    phone: 'Call 98765 43210',
    email: 'a.rao@example.com',
    link: 'www.example.com',
    address: 'Flat 12, MG Road',
  };
  const mine = async (name = 'Hall ideas') => {
    const id = await board(name, poster);
    const items: string[] = [];
    for (const text of ['Cane chairs', 'Lime wash', 'Low shelf'])
      items.push(await note(id, text, poster));
    return { id, items };
  };
  const send = (boardId: string, items: string[], over: Record<string, unknown> = {}) =>
    as('post', '/publications', poster)
      .set('Idempotency-Key', randomUUID())
      .send({
        kind: 'board',
        board_id: boardId,
        item_ids: items,
        statement_version: STATEMENT,
        statement_accepted: true,
        display_name: 'Ira M.',
        ...over,
      });
  const swatch = async (boardId: string, name: string) => {
    const res = await as('post', `/boards/${boardId}/items`, poster)
      .set('Idempotency-Key', randomUUID())
      .send({ kind: 'colour_swatch', swatch: { hex: '#c9a87a', name } })
      .expect(201);
    return (res.body as { item: { id: string } }).item.id;
  };
  const stored = async () => {
    const [row] = await h.db.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM publications`;
    return row!.n;
  };
  const publicPage = (id: string) => request(k.server()).get(`${API}/publications/${id}/public`);

  it.each([1, 2, 3, 4, 5])(
    'a withdrawn page is 404 within 60 s, run %i of 5 (PT-08 AC-3)',
    async () => {
      const b = await mine();
      const pub = Publication.parse((await send(b.id, b.items).expect(201)).body);
      await publicPage(pub.id).expect(200);
      const asked = Date.now();
      await as('post', `/publications/${pub.id}/withdraw`, poster).expect(200);
      await publicPage(pub.id).expect(404);
      expect(Date.now() - asked).toBeLessThan(60_000);
    },
  );

  // Phones and links are refused when typed today; SQL stands for text stored before that screen.
  // Labels have no route that adds them to a board's items.
  it.each(Object.entries(WORDS))(
    'contact text (%s) is refused in a ticked note, label, swatch name or board name (PT-08 AC-5)',
    async (_kind, words) => {
      const b = await mine();
      const inNote = await note(b.id, 'Plain', poster);
      await h.db.sql`UPDATE board_items SET note_text = ${words} WHERE id = ${inNote}`;
      const [label] = await h.db.sql<{ id: string }[]>`
        INSERT INTO board_items (board_id, kind, label_text, sort_order, added_by_user_id)
        VALUES (${b.id}, 'label', ${words}, 50, ${poster.userId}) RETURNING id`;
      const inSwatch = await swatch(b.id, words);
      const before = await stored();
      for (const [where, id] of [
        ['note', inNote],
        ['label', label!.id],
        ['swatch name', inSwatch],
      ] as const) {
        const res = await send(b.id, [...b.items, id]);
        expect(res.status, where).toBe(422);
        expect(res.body.error.details.items, where).toEqual([
          { item_id: id, reason: 'contact_detail' },
        ]);
      }
      const named = await mine();
      await h.db.sql`UPDATE boards SET name = ${words} WHERE id = ${named.id}`;
      const res = await send(named.id, named.items).expect(400);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(res.body.error.details.fields).toEqual([{ path: 'title', rule: 'contact_detail' }]);
      expect(await stored()).toBe(before);
    },
  );

  const ADDRESSES = [
    '12 MG Road, Indore',
    'Her home is 45 Station Street',
    'Flat 12, Green Heights',
    'B-204 Green Heights, Whitefield',
    'A-14 Vasant Vihar, New Delhi',
    '#45, 3rd Cross, Indiranagar, Bengaluru',
    '2nd floor, 14/3 Residency Road, Bengaluru',
    'Lives at 21, 4th Cross, Indiranagar 560038',
  ];

  it('an address is refused in a ticked note, the board name and the display name (PT-08 AC-5)', async () => {
    const b = await mine();
    const before = await stored();
    for (const words of ADDRESSES) {
      await h.valkey.flushdb();
      const id = await note(b.id, 'Plain', poster);
      await h.db.sql`UPDATE board_items SET note_text = ${words} WHERE id = ${id}`;
      const res = await send(b.id, [...b.items, id]);
      expect(res.status, words).toBe(422);
      expect(res.body.error.details.items, words).toEqual([
        { item_id: id, reason: 'contact_detail' },
      ]);
    }
    const named = await mine();
    await h.db
      .sql`UPDATE boards SET name = 'B-204 Green Heights, Whitefield' WHERE id = ${named.id}`;
    for (const [path, attempt] of [
      ['title', () => send(named.id, named.items)],
      ['display_name', () => send(b.id, b.items, { display_name: '12 MG Road, Indore' })],
    ] as const) {
      const res = await attempt();
      expect(res.status, path).toBe(400);
      expect(res.body.error.details.fields, path).toEqual([{ path, rule: 'contact_detail' }]);
    }
    expect(await stored()).toBe(before);
    // The same board and ticks, under a plain name, do publish: the address was the only fault.
    await send(b.id, b.items).expect(201);
  });

  it('the public page of a normal publication holds no contact detail (PT-08 AC-5)', async () => {
    const b = await mine('Dining corner');
    const ticked = [...b.items, await swatch(b.id, 'Teak brown')];
    // On the board but not ticked: it must not travel.
    await note(b.id, `Carpenter: ${WORDS.email}, ${WORDS.address}`, poster);
    const pub = Publication.parse((await send(b.id, ticked).expect(201)).body);
    const res = await publicPage(pub.id).expect(200);
    expect(res.text).not.toContain('Carpenter');
    const page = PublicPublication.parse(res.body);
    expect(page.items).toHaveLength(4);
    const words = [
      page.title,
      page.display_name,
      ...page.items.map((i) =>
        i.kind === 'swatch' ? i.name : i.kind === 'picture' ? i.label : i.text,
      ),
    ].join('\n');
    // Own patterns, so the screen under test does not mark its own work.
    for (const found of [/\d[\d -]{8,}\d/, /@/, /https?:|www\./i, /\b(flat|house|road|street)\b/i])
      expect(words).not.toMatch(found);
  });

  it('12 ineligible items are each refused and store nothing (PT-08 AC-9)', async () => {
    await overrides({ ...ON, mvx_board_collab: true });
    const pro = await k.verifiedPro('Meera Shah');
    const images = (await k.kit.published(pro.token, 2, 'Calm study')).images.map((i) => i.id);
    const ok = await mine();
    const add = async (body: object) => {
      const res = await as('post', `/boards/${ok.id}/items`, poster)
        .set('Idempotency-Key', randomUUID())
        .send(body)
        .expect(201);
      return (res.body as { item: { id: string } }).item.id;
    };
    const idea = await add({ kind: 'idea', portfolio_image_id: images[0] });
    // Saved while it was fine, and held by staff afterwards.
    const held = await add({ kind: 'idea', portfolio_image_id: images[1] });
    await h.db.sql`UPDATE files SET moderation_status = 'flagged'
                    WHERE id = (SELECT file_id FROM portfolio_images WHERE id = ${images[1]!})`;

    const theirs = await board('Theirs', other);
    const theirNote = await note(theirs, 'Their note', other);
    const elsewhere = await mine('My other board');
    const removed = await note(ok.id, 'Taken off', poster);
    await request(k.server())
      .delete(`${API}/boards/${ok.id}/items/${removed}`)
      .set(bearer(poster.token))
      .expect(204);
    const withEmail = await note(ok.id, 'Plain', poster);
    await h.db.sql`UPDATE board_items SET note_text = ${WORDS.email} WHERE id = ${withEmail}`;

    // Another person joins the board as an editor and writes on it.
    const [u] = await h.db.sql<{ phone: string }[]>`
      SELECT phone FROM users WHERE id = ${other.userId}`;
    await as('post', `/boards/${ok.id}/members`, poster)
      .send({ phone: u!.phone, role: 'editor' })
      .expect(200);
    await as('post', `/boards/invitations/${ok.id}/accept`, other).expect(200);
    const collab = await as('post', `/boards/${ok.id}/member-items`, other)
      .set('Idempotency-Key', randomUUID())
      .send({ kind: 'note', note_text: 'A friend wrote this' })
      .expect(201);
    const collabNote = (collab.body as { item: { id: string } }).item.id;

    // The other kinds are written as rows, as the tables allow them.
    const row = async (kind: string, column: string, value: string) =>
      (
        await h.db.sql<{ id: string }[]>`
          INSERT INTO board_items (board_id, kind, ${h.db.sql(column)}, sort_order, added_by_user_id)
          VALUES (${ok.id}, ${kind}::board_item_kind, ${value}, 90, ${poster.userId})
          RETURNING id`
      )[0]!.id;
    const [photo] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, visibility, storage_key, mime, size_bytes,
                         scan_status, moderation_status, exif_stripped, upload_completed_at)
      VALUES (${poster.userId}, 'board_photo', 'private', ${`files/${randomUUID()}/x.jpg`},
              'image/jpeg', 10, 'clean', 'pending', true, now())
      RETURNING id`;
    const boardPhoto = await row('own_photo', 'file_id', photo!.id);

    const [maker] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_makers (slug, name, status)
      VALUES ('test-pub-maker', 'TEST Maker', 'active') RETURNING id`;
    const [supplier] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_suppliers (slug, name, city, status, verified_at)
      VALUES ('test-pub-supplier', 'TEST Supplier', 'gurugram', 'active', now()) RETURNING id`;
    const [source] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_sources (kind, name, supplier_id)
      VALUES ('supplier_sheet', 'TEST sheet', ${supplier!.id}) RETURNING id`;
    const [prod] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_products (maker_id, slug, name, category, styles, materials, colours,
                                      review_state, status, source_id, supplier_id)
      VALUES (${maker!.id}, 'test-pub-bed', 'TEST bed', 'bed', ${['japandi']}, ${['solid_wood']},
              ${['walnut']}, 'approved', 'active', ${source!.id}, ${supplier!.id}) RETURNING id`;
    const product = await row('product', 'product_id', prod!.id);

    const [category] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM studio_categories ORDER BY slug LIMIT 1`;
    const [design] = await h.db.sql<{ id: string }[]>`
      INSERT INTO studio_designs (source_kind, portfolio_image_id, category_id, title, summary,
                                  is_seed, status, published_at)
      VALUES ('idea', ${images[0]!}, ${category!.id}, 'TEST design', 'Teak.', false, 'published',
              now()) RETURNING id`;
    const libraryDesign = await row('library_design', 'studio_design_id', design!.id);

    const [run] = await h.db.sql<{ id: string }[]>`
      INSERT INTO ai_runs (user_id, capability, status, prompt_version, input_hash, consent_version,
                           data_left_india, started_at, finished_at)
      VALUES (${poster.userId}, 'room_redesign', 'done', 'c4', ${'a'.repeat(64)}, 'v1', false,
              now(), now()) RETURNING id`;
    const [out] = await h.db.sql<{ id: string }[]>`
      INSERT INTO ai_run_outputs (run_id, variant_index) VALUES (${run!.id}, 0) RETURNING id`;
    const concept = await row('ai_design', 'ai_run_output_id', out!.id);

    const cases: [string, string, string][] = [
      ['a saved idea', idea, 'kind_not_supported'],
      ['a saved idea whose picture is held', held, 'kind_not_supported'],
      ['a board photo', boardPhoto, 'kind_not_supported'],
      ['a product', product, 'kind_not_supported'],
      ['a library design', libraryDesign, 'kind_not_supported'],
      ['a Tatva AI concept', concept, 'kind_not_supported'],
      ["a collaborator's note", collabNote, 'not_yours'],
      ['a forged item id', randomUUID(), 'not_on_board'],
      ["another member's item", theirNote, 'not_on_board'],
      ['an item of my other board', elsewhere.items[0]!, 'not_on_board'],
      ['a removed item', removed, 'not_on_board'],
      ['a note with an email', withEmail, 'contact_detail'],
    ];
    expect(cases).toHaveLength(12);
    const before = await stored();
    for (const [name, id, reason] of cases) {
      const res = await send(ok.id, [...ok.items, id]);
      expect(res.status, name).toBe(422);
      expect(res.body.error.details.items, name).toEqual([{ item_id: id, reason }]);
      expect(await stored(), name).toBe(before);
    }
    // Without the refused item, the same ticks publish.
    await send(ok.id, ok.items).expect(201);
  });

  it('6 refused publish requests store nothing (PT-08 AC-9)', async () => {
    const ok = await mine();
    const theirs = await board('Theirs', other);
    const theirNote = await note(theirs, 'Their note', other);
    const gone = await mine('Deleted board');
    await request(k.server())
      .delete(`${API}/boards/${gone.id}`)
      .set(bearer(poster.token))
      .expect(204);
    const named = await mine(WORDS.address);
    const cases: [string, () => ReturnType<typeof send>, number, string][] = [
      ["another member's board", () => send(theirs, [theirNote]), 404, 'BOARD_NOT_FOUND'],
      ['a deleted board', () => send(gone.id, gone.items), 404, 'BOARD_NOT_FOUND'],
      ['two items', () => send(ok.id, ok.items.slice(0, 2)), 422, 'too_few_items'],
      [
        'statement not accepted',
        () => send(ok.id, ok.items, { statement_accepted: false }),
        400,
        'statement_accepted',
      ],
      [
        'an old statement',
        () => send(ok.id, ok.items, { statement_version: 'old-1' }),
        400,
        'statement_version',
      ],
      ['an address as the board name', () => send(named.id, named.items), 400, 'contact_detail'],
    ];
    expect(cases).toHaveLength(6);
    const before = await stored();
    for (const [name, attempt, status, says] of cases) {
      const res = await attempt();
      expect(res.status, name).toBe(status);
      expect(JSON.stringify(res.body), name).toContain(says);
      expect(await stored(), name).toBe(before);
    }
  });
});

/** PT-08 FR-1 and FR-5: a member's own Tatva AI picture, only in its own labelled collection. */
describe('publishing a Tatva AI concept (PT-08 FR-1, FR-5)', () => {
  const STATED = 'ai-concept-1';
  const LABEL = 'Made with Tatva AI';

  async function picture(
    who: Member,
    o: { moderation?: string; ai?: boolean; room?: string } = {},
  ): Promise<{ version: string; design: string; file: string }> {
    const file = randomUUID();
    const v = JSON.stringify({ display: `files/${file}/d.jpg`, thumb: `files/${file}/t.jpg` });
    await h.db.sql`
      INSERT INTO files (id, owner_user_id, purpose, storage_key, mime, size_bytes, width, height, scan_status,
                         moderation_status, exif_stripped, upload_completed_at, source_kind, variants)
      VALUES (${file}, ${who.userId}, 'ai_output', ${`files/${file}/o.jpg`}, 'image/jpeg', 10, 100, 75, 'clean',
              ${o.moderation ?? 'approved'}, true, now(), 'ai_output', ${v}::jsonb)`;
    const [d] = await h.db.sql<{ id: string }[]>`
      INSERT INTO design_projects (owner_user_id, title, room_type, kind)
      VALUES (${who.userId}, 'Asha Kapoor 9876543210', ${o.room ?? 'living'}, 'workspace') RETURNING id`;
    const [row] = await h.db.sql<{ id: string }[]>`
      INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
      VALUES (${d!.id}, ${who.userId}, 2, ${o.ai === false ? 'original' : 'ai_redesign'}, ${file}, ${file},
              ${o.ai !== false}) RETURNING id`;
    return { version: row!.id, design: d!.id, file };
  }
  const send = (
    version: string,
    over: Record<string, unknown> = {},
    key = randomUUID(),
    who = owner,
  ) =>
    as('post', '/publications', who)
      .set('Idempotency-Key', key)
      .send({
        kind: 'ai_concept',
        version_id: version,
        title: 'Warm living room',
        statement_version: STATED,
        statement_accepted: true,
        display_name: 'Asha K.',
        ...over,
      });
  const guest = (path: string) => request(k.server()).get(`${API}${path}`);
  const collection = async (path = '/publications/concepts', who?: Member) =>
    PublishedConceptList.parse(
      (who ? await as('get', path, who).expect(200) : await guest(path).expect(200)).body,
    );
  const rowsFor = async (version: string) =>
    (await h.db.sql`SELECT 1 FROM publications WHERE item_id = ${version}`).length;

  it('shows the picture with its label on its own page and in the collection, and nowhere else', async () => {
    const p = await picture(owner);
    const pub = Publication.parse((await send(p.version).expect(201)).body);
    expect(pub).toMatchObject({ kind: 'ai_concept', item_id: p.version, item_count: 1 });

    const body = (await guest(`/publications/${pub.id}/public`).expect(200)).body;
    const page = PublicPublication.parse(body);
    expect(page).toMatchObject({ kind: 'ai_concept', title: 'Warm living room' });
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ kind: 'picture', label: LABEL });
    // Not the design's private name, the owner, the version or the original file.
    const text = JSON.stringify(body);
    for (const secret of ['9876543210', 'Kapoor', owner.userId, p.version, p.design, '/o.jpg'])
      expect(text).not.toContain(secret);

    const mine = (await collection()).data.find((c) => c.id === pub.id);
    expect(mine).toMatchObject({
      title: 'Warm living room',
      display_name: 'Asha K.',
      label: LABEL,
    });
    // AC-4: the default feed holds no such picture.
    await h.db.sql`
      INSERT INTO settings (key, value) VALUES ('features.canvas', '{"enabled":true}'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
    const feed = await guest('/ideas?limit=50').expect(200);
    IdeaList.parse(feed.body);
    expect(JSON.stringify(feed.body)).not.toContain(p.file);

    const [proof] = await h.db.sql`
      SELECT statement_version, content_sha256 FROM publications WHERE id = ${pub.id}`;
    expect(proof).toMatchObject({ statement_version: STATED });
    expect(proof!.content_sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a list that did not ask for concepts holds boards only, so an older app can read it', async () => {
    const p = await picture(owner);
    const pub = Publication.parse((await send(p.version).expect(201)).body);
    const kinds = async (path: string) =>
      PublicationList.parse((await as('get', path).expect(200)).body).data;
    expect((await kinds('/publications')).every((x) => x.kind === 'board')).toBe(true);
    const concepts = await kinds('/publications?kind=ai_concept');
    expect(concepts.every((x) => x.kind === 'ai_concept')).toBe(true);
    expect(concepts.map((x) => x.id)).toContain(pub.id);
  });

  it('refuses what is not a cleared Tatva AI picture of the caller, and stores nothing', async () => {
    const waiting = await picture(owner, { moderation: 'pending' });
    const held = await picture(owner, { moderation: 'removed' });
    const photo = await picture(owner, { ai: false });
    const theirs = await picture(other);
    for (const id of [waiting.version, held.version]) {
      const r = await send(id).expect(409);
      expect(r.body.error.code).toBe('AI_OUTPUT_UNDER_REVIEW');
    }
    expect((await send(photo.version).expect(422)).body.error).toMatchObject({
      code: 'CANNOT_PUBLISH',
      details: { reason: 'not_a_concept' },
    });
    await send(theirs.version).expect(404);
    const ok = await picture(owner);
    for (const over of [
      { statement_version: 'member-board-1' },
      { statement_accepted: false },
      { title: 'Call 9876543210' },
      { title: '  ' },
      { display_name: 'asha@example.com' },
    ])
      await send(ok.version, over).expect(400);
    for (const id of [waiting, held, photo, theirs, ok]) expect(await rowsFor(id.version)).toBe(0);
  });

  it('a board cannot be published under the concept statement', async () => {
    const b = await boardWith(3);
    await publish(b.id, b.items, { statement_version: STATED }).expect(400);
  });

  it('one key makes one page, and a second page of the same picture is refused', async () => {
    const p = await picture(owner);
    const key = randomUUID();
    const first = (await send(p.version, {}, key).expect(201)).body.id;
    const again = await send(p.version, {}, key);
    expect(again.body.id).toBe(first);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect((await send(p.version).expect(422)).body.error.details.reason).toBe('already_published');
    expect(await rowsFor(p.version)).toBe(1);
  });

  it('leaves both places at once when withdrawn, taken down, or its design is deleted', async () => {
    const hide: ((p: Awaited<ReturnType<typeof picture>>, pub: string) => Promise<unknown>)[] = [
      (_p, pub) => as('post', `/publications/${pub}/withdraw`).expect(200),
      (p) => h.db.sql`UPDATE files SET moderation_status = 'removed' WHERE id = ${p.file}`,
      (p) => h.db.sql`UPDATE design_projects SET deleted_at = now() WHERE id = ${p.design}`,
    ];
    for (const act of hide) {
      const p = await picture(owner);
      const pub = (await send(p.version).expect(201)).body.id as string;
      expect((await collection()).data.map((c) => c.id)).toContain(pub);
      await act(p, pub);
      await guest(`/publications/${pub}/public`).expect(404);
      expect((await collection()).data.map((c) => c.id)).not.toContain(pub);
    }
  });

  it('pages newest first without a gap or a repeat, by room, and hides people who blocked each other', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 26; i++) {
      const p = await picture(owner, { room: 'pooja' });
      ids.unshift((await send(p.version).expect(201)).body.id as string);
    }
    const one = await collection('/publications/concepts?room=pooja');
    expect(one.data).toHaveLength(24);
    const two = await collection(
      `/publications/concepts?room=pooja&cursor=${encodeURIComponent(one.next_cursor!)}`,
    );
    expect(two.next_cursor).toBeNull();
    expect([...one.data, ...two.data].map((c) => c.id)).toEqual(ids);
    // A cursor belongs to the list it came from.
    await guest(`/publications/concepts?cursor=${encodeURIComponent(one.next_cursor!)}`).expect(
      400,
    );

    expect((await collection('/publications/concepts?room=pooja', other)).data).toHaveLength(24);
    await h.db.sql`
      INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${other.userId}, ${owner.userId})`;
    expect((await collection('/publications/concepts?room=pooja', other)).data).toHaveLength(0);
    await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${other.userId}`;
  });

  /** Offers the privacy reason, which holds at once. */
  const moderationV2 = async () => {
    await h.db.sql`
      INSERT INTO settings (key, value) VALUES ('features.mvx_moderation_v2', '{"enabled":true}'::jsonb)
      ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
    await overrides({ ...ON, mvx_moderation_v2: true });
  };

  it('is reported, held, hidden or given back by staff, and withdrawing does not lift the hold (PT-10 FR-1)', async () => {
    const report = (who: Member, id: string, reason: string) =>
      as('post', '/reports', who)
        .set('Idempotency-Key', randomUUID())
        .send({ target_type: 'publication', target_id: id, reason });
    await moderationV2();
    const p = await picture(owner);
    const { id } = Publication.parse((await send(p.version).expect(201)).body);
    const stranger = await k.homeowner('Mira Sen', 'homeowner');
    await report(owner, id, 'spam').expect(422);
    await report(stranger, randomUUID(), 'spam').expect(404);

    // One ordinary report waits for staff and leaves the reporter's own collection at once.
    await report(stranger, id, 'spam').expect(201);
    await guest(`/publications/${id}/public`).expect(200);
    const seen = async (who?: Member) =>
      (await collection('/publications/concepts', who)).data.some((c) => c.id === id);
    expect(await seen(stranger)).toBe(false);
    expect(await seen()).toBe(true);

    // A privacy report holds the page at once, everywhere, and the owner is told without its title.
    const { report_id: held } = (await report(other, id, 'privacy').expect(201)).body as {
      report_id: string;
    };
    await guest(`/publications/${id}/public`).expect(404);
    expect(await seen()).toBe(false);
    const told = () => h.db.sql<{ title: string; body: string | null }[]>`
      SELECT title, body FROM notifications
       WHERE user_id = ${owner.userId} AND event_code = 'NTF-33' ORDER BY created_at`;
    expect(await told()).toHaveLength(1);

    // Withdrawing it, then publishing the same picture again, is no way round the hold.
    await as('post', `/publications/${id}/withdraw`).expect(200);
    const again = await send(p.version).expect(422);
    expect(JSON.stringify(again.body)).toContain('under_review');

    const ops = await staffSession(h, 'ops-publication@tatva.test', 'ops');
    const file = await request(k.server())
      .get(`${API}/admin/reports/${held}`)
      .set('Cookie', ops)
      .set('X-Access-Reason', 'Report%20review')
      .expect(200);
    expect(file.body.target ?? file.body).toMatchObject({
      type: 'publication',
      page: 'ai_concept',
      title: 'Warm living room',
      display_name: 'Asha K.',
      file_id: p.file,
      withdrawn: true,
      held: true,
    });
    // Staff open the reported picture, audited, though it had passed its check.
    await request(k.server())
      .get(`${API}/admin/files/${p.file}`)
      .set('Cookie', ops)
      .set('X-Access-Reason', 'Report%20review')
      .expect(200);
    const decide = (rid: string, body: object) =>
      request(k.server())
        .post(`${API}/admin/reports/${rid}/decision`)
        .set('Cookie', ops)
        .set('Origin', ADMIN_ORIGIN)
        .set('X-Action-Reason', encodeURIComponent('Checked the report'))
        .send(body);
    await decide(held, { action: 'dismiss', reason_code: 'no_violation', note: 'Fine' }).expect(
      200,
    );
    // Given back: a page its owner withdrew stays down, and the picture may be published again.
    await guest(`/publications/${id}/public`).expect(404);
    const second = Publication.parse((await send(p.version).expect(201)).body);
    const { report_id: rid } = (await report(stranger, second.id, 'spam').expect(201)).body as {
      report_id: string;
    };
    await decide(rid, { action: 'hide', reason_code: 'spam', note: 'Spam' }).expect(200);
    await guest(`/publications/${second.id}/public`).expect(404);
    const mine = Publication.parse(
      (await as('get', `/publications/${second.id}`).expect(200)).body,
    );
    expect(mine.status).toBe('held');
    const notices = await told();
    expect(notices).toHaveLength(2);
    expect(notices[1]!.title).toMatch(/^A page you published was hidden\./);
    expect(JSON.stringify(notices)).not.toContain('Warm living room');
  });

  it('a held page that was not withdrawn is shown again when staff find nothing wrong', async () => {
    await moderationV2();
    const p = await picture(owner);
    const { id } = Publication.parse((await send(p.version).expect(201)).body);
    const r = await as('post', '/reports', other)
      .set('Idempotency-Key', randomUUID())
      .send({ target_type: 'publication', target_id: id, reason: 'privacy' })
      .expect(201);
    await guest(`/publications/${id}/public`).expect(404);
    const ops = await staffSession(h, 'ops-publication2@tatva.test', 'ops');
    await request(k.server())
      .post(`${API}/admin/reports/${(r.body as { report_id: string }).report_id}/decision`)
      .set('Cookie', ops)
      .set('Origin', ADMIN_ORIGIN)
      .set('X-Action-Reason', encodeURIComponent('Checked the report'))
      .send({ action: 'dismiss', reason_code: 'no_violation', note: 'Fine' })
      .expect(200);
    await guest(`/publications/${id}/public`).expect(200);
  });

  it('is 404 for everyone while either switch is off', async () => {
    const p = await picture(owner);
    const pub = (await send(p.version).expect(201)).body.id as string;
    for (const off of ['mvx_publish_v2', 'mvx_member_publish']) {
      await overrides({ ...ON, [off]: false });
      await send((await picture(owner)).version).expect(404);
      await guest('/publications/concepts').expect(404);
      await guest(`/publications/${pub}/public`).expect(404);
    }
  });
});
