import { randomUUID } from 'node:crypto';
import {
  BoardDetail,
  BoardFacets,
  BoardIdeas,
  BoardProfessionals,
  BoardSearchResult,
  BoardSections,
} from '@tatva/contracts';
import { LIBRARY_HOLDER_USER_ID } from '@tatva/db';
import { keys } from '@tatva/storage';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * SMC-01, server part: sections, search inside one board, facets, and the ideas and professionals
 * that share them, against the real database. Both switches stored off; each test turns on its own.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let ho: Member;
let other: Member;
let pro: Member & { proId: string };
let far: Member & { proId: string };
/** The photos of one Japandi bedroom, one modern kitchen (both `pro`) and one modern kitchen (`far`). */
let bedroom: { id: string; images: { id: string }[] };
let kitchen: { id: string; images: { id: string }[] };
let farKitchen: { id: string; images: { id: string }[] };
let styles: { slug: string; name: string }[];

const BOARDS = '/api/v1/boards';
const call = (m: 'get' | 'post' | 'patch' | 'delete', path: string, who: Member = ho) =>
  request(k.server())[m](`${BOARDS}${path}`).set(bearer(who.token));
const set = (key: string, value: object) => h.db.sql`
  INSERT INTO settings (key, value) VALUES (${key}, ${JSON.stringify(value)}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;
const overrides = (o: Record<string, boolean>) => set('features.flags', { overrides: o });
const ON = {
  collections: true,
  smc_board_sections: true,
  smc_board_discovery: true,
  inspiration_feed: true,
  project_spine: true,
  studio: false,
};

async function board(name = 'Our flat', who: Member = ho) {
  const res = await call('post', '', who).set('Idempotency-Key', randomUUID()).send({ name });
  return BoardDetail.parse(res.body).id;
}
async function add(boardId: string, body: object, who: Member = ho): Promise<string> {
  const res = await call('post', `/${boardId}/items`, who)
    .set('Idempotency-Key', randomUUID())
    .send(body);
  expect([res.status, res.body]).toEqual([201, expect.anything()]);
  return (res.body as { item: { id: string } }).item.id;
}
const idea = (p: { images: { id: string }[] }, n = 0) => ({
  kind: 'idea',
  portfolio_image_id: p.images[n]!.id,
});
const note = (note_text: string) => ({ kind: 'note', note_text });
const sections = async (boardId: string) =>
  BoardSections.parse((await call('get', `/${boardId}/sections`).expect(200)).body);
const section = async (boardId: string, name: string) =>
  BoardSections.parse(
    (await call('post', `/${boardId}/sections`).send({ name }).expect(200)).body,
  ).sections.find((s) => s.name === name)!.id;
const move = (boardId: string, body: object) => call('post', `/${boardId}/items/move`).send(body);
const search = async (boardId: string, body: object) =>
  BoardSearchResult.parse((await call('post', `/${boardId}/search`).send(body).expect(200)).body)
    .item_ids;

/** A published library design of one room (no storage objects: none are read). */
async function libraryDesign(title: string, room: string): Promise<string> {
  const [source] = await h.db.sql<{ id: string }[]>`
    INSERT INTO content_sources (channel, name) VALUES ('tatva_editorial', 'Tatva editorial') RETURNING id`;
  const [licence] = await h.db.sql<{ id: string }[]>`
    INSERT INTO content_licences (source_id, licence_type, rights_holder, allowed_commercial, allowed_edit,
                                  attribution_required, attribution_text, starts_at, review_due_at)
    VALUES (${source!.id}, 'tatva-assignment', 'Tatva Environment', true, true, true,
            'Photo for Tatva (test image)', now() - interval '30 days', now() + interval '180 days')
    RETURNING id`;
  const fileId = randomUUID();
  const variants = {
    original: keys.variant(fileId, 'original'),
    display: keys.variant(fileId, 'display'),
    thumb: keys.variant(fileId, 'thumb'),
  };
  const meta = {
    display: { w: 2048, h: 1365, bytes: 1000 },
    thumb: { w: 480, h: 320, bytes: 100 },
  };
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, storage_key, mime, size_bytes, width, height,
                       scan_status, moderation_status, exif_stripped, upload_completed_at,
                       source_kind, rights, variants, variants_meta)
    VALUES (${fileId}, ${LIBRARY_HOLDER_USER_ID}, 'library_asset', ${variants.original}, 'image/jpeg',
            1000, 2400, 1600, 'clean', 'approved', true, now(), 'tatva_owned',
            ${JSON.stringify({ licence_id: 'tatva-assignment', licence_record_id: licence!.id })}::jsonb,
            ${JSON.stringify(variants)}::jsonb, ${JSON.stringify(meta)}::jsonb)`;
  const [category] = await h.db.sql<{ id: string }[]>`SELECT id FROM studio_categories LIMIT 1`;
  const [design] = await h.db.sql<{ id: string }[]>`
    INSERT INTO studio_designs (source_kind, file_id, category_id, title, attribution, status, published_at)
    VALUES ('licensed', ${fileId}, ${category!.id}, ${title},
            ${JSON.stringify({ creator: 'Tatva Environment', licence_id: licence!.id, source_ref: null, consent_ref: null, label: 'tatva_editorial' })}::jsonb,
            'published', now()) RETURNING id`;
  await h.db.sql`
    INSERT INTO library_assets (status, source_id, licence_id, file_id, title, room_type, category_id,
                                content_kind, checklist, studio_design_id, published_at)
    VALUES ('published', ${source!.id}, ${licence!.id}, ${fileId}, ${title}, ${room}::room_type,
            ${category!.id}, 'editorial', '{}'::jsonb, ${design!.id}, now())`;
  return design!.id;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 14 });
  k = conversationKit(h, '9871');
  ho = await k.homeowner('Priya Mehta', 'homeowner');
  other = await k.homeowner('Asha Verma', 'homeowner');
  pro = await k.verifiedPro('Meera Shah');
  far = await k.verifiedPro('Kabir Rao');
  bedroom = await k.kit.published(pro.token, 2, 'Quiet bedroom');
  kitchen = await k.kit.published(pro.token, 2, 'Bright kitchen');
  farKitchen = await k.kit.published(far.token, 2, 'Long kitchen');
  styles = (await h.db.sql<{ slug: string; name: string }[]>`
    SELECT slug, name FROM styles ORDER BY slug LIMIT 2`) as { slug: string; name: string }[];
  expect(styles).toHaveLength(2);
  for (const s of styles)
    await h.db.sql`UPDATE styles SET status = 'active' WHERE slug = ${s.slug}`;
  await h.db.sql`DELETE FROM portfolio_project_styles`;
  for (const [p, room, style] of [
    [bedroom, 'bedroom', styles[0]!.slug],
    [kitchen, 'kitchen', styles[1]!.slug],
    [farKitchen, 'kitchen', styles[1]!.slug],
  ] as const) {
    await h.db.sql`UPDATE portfolio_projects SET room_type = ${room} WHERE id = ${p.id}`;
    await h.db.sql`INSERT INTO portfolio_project_styles (project_id, style_id)
                   SELECT ${p.id}, id FROM styles WHERE slug = ${style}`;
  }
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.valkey.flushdb();
  await overrides(ON);
});

describe('while a switch is off', () => {
  it('every section route answers 404, and discovery needs its own switch', async () => {
    const b = await board();
    const id = randomUUID();
    await overrides({ ...ON, smc_board_sections: false });
    for (const [m, path, body] of [
      ['get', '/sections', undefined],
      ['post', '/sections', { name: 'Window wall' }],
      ['post', '/sections/from-rooms', undefined],
      ['patch', `/sections/${id}`, { position: 0 }],
      ['delete', `/sections/${id}`, undefined],
      ['post', '/items/move', { item_ids: [id], section_id: null }],
      ['post', '/search', { q: 'teak' }],
      ['get', '/facets', undefined],
      ['get', '/ideas', undefined],
      ['get', '/professionals', undefined],
    ] as const)
      expect([path, (await call(m, `/${b}${path}`).send(body)).status]).toEqual([path, 404]);
    await overrides({ ...ON, smc_board_discovery: false });
    await call('get', `/${b}/sections`).expect(200);
    await call('get', `/${b}/ideas`).expect(404);
    await call('get', `/${b}/professionals`).expect(404);
  });

  it('the shapes installed phones know are unchanged by a section', async () => {
    const b = await board();
    const item = await add(b, note('Teak'));
    await move(b, { item_ids: [item], section_id: await section(b, 'Wood') }).expect(200);
    // Parsed strictly: a new key would fail here as it would on a phone.
    const detail = BoardDetail.parse((await call('get', `/${b}`).expect(200)).body);
    expect(detail.items.map((i) => i.id)).toEqual([item]);
  });
});

describe('sections', () => {
  it('adds, renames, orders and removes; a name is used once whatever its capitals', async () => {
    const b = await board();
    const wood = await section(b, 'Wood');
    await section(b, 'Lights');
    const fabric = await section(b, 'Fabric');
    const names = async () => (await sections(b)).sections.map((s) => s.name);
    expect(await names()).toEqual(['Wood', 'Lights', 'Fabric']);
    const taken = await call('post', `/${b}/sections`).send({ name: 'WOOD' });
    expect(taken.status).toBe(400);
    expect(JSON.stringify(taken.body)).toContain('name_taken');
    expect(JSON.stringify(taken.body)).not.toContain('WOOD');
    await call('patch', `/${b}/sections/${fabric}`).send({ position: 0 }).expect(200);
    await call('patch', `/${b}/sections/${wood}`).send({ name: 'wood' }).expect(200);
    expect(await names()).toEqual(['Fabric', 'wood', 'Lights']);
    await call('post', `/${b}/sections`).send({ name: 'Call 9876543210' }).expect(422);

    const item = await add(b, note('Keep the swing'));
    await move(b, { item_ids: [item], section_id: wood }).expect(200);
    const after = BoardSections.parse(
      (await call('delete', `/${b}/sections/${wood}`).expect(200)).body,
    );
    expect(after.sections.map((s) => s.name)).toEqual(['Fabric', 'Lights']);
    expect(after.unsorted_item_ids).toEqual([item]);
  });

  it('moves items in the order asked, and keeps one order without gaps over the board', async () => {
    const b = await board();
    const [a, c, d, e] = [
      await add(b, note('one')),
      await add(b, note('two')),
      await add(b, note('three')),
      await add(b, note('four')),
    ];
    const s = await section(b, 'Wood');
    await move(b, { item_ids: [d, a], section_id: s }).expect(200);
    expect((await sections(b)).sections[0]!.item_ids).toEqual([d, a]);
    await move(b, { item_ids: [e], section_id: s, before_item_id: a }).expect(200);
    const now = await sections(b);
    expect(now.sections[0]!.item_ids).toEqual([d, e, a]);
    expect(now.unsorted_item_ids).toEqual([c]);
    const order = await h.db.sql<{ sort_order: number }[]>`
      SELECT sort_order FROM board_items WHERE board_id = ${b} ORDER BY sort_order`;
    expect(order.map((r) => r.sort_order)).toEqual([0, 1, 2, 3]);
    // `before` must be in the section the items go to.
    await move(b, { item_ids: [a], section_id: s, before_item_id: c }).expect(404);
    await move(b, { item_ids: [a], section_id: null }).expect(200);
    expect((await sections(b)).unsorted_item_ids).toEqual([c, a]);
  });

  it('an item moved to another board by the older route leaves its section behind', async () => {
    const b = await board();
    const to = await board('Second');
    const item = await add(b, note('Cane'));
    await move(b, { item_ids: [item], section_id: await section(b, 'Wood') }).expect(200);
    await call('patch', `/${b}/items/${item}`).send({ move_to_board_id: to }).expect(200);
    expect((await sections(to)).unsorted_item_ids).toEqual([item]);
    expect((await sections(b)).sections[0]!.item_ids).toEqual([]);
  });

  it("another member's board, section or item is not found, and nothing changes", async () => {
    const b = await board();
    const mine = await section(b, 'Wood');
    const item = await add(b, note('Cane'));
    const theirs = await board('Theirs', other);
    const their = BoardSections.parse(
      (await call('post', `/${theirs}/sections`, other).send({ name: 'Hers' }).expect(200)).body,
    ).sections[0]!.id;
    const theirItem = await add(theirs, note('Hers'), other);
    await call('get', `/${b}/sections`, other).expect(404);
    await call('post', `/${b}/search`, other).send({ q: 'Cane' }).expect(404);
    await call('get', `/${b}/facets`, other).expect(404);
    await call('get', `/${b}/ideas`, other).expect(404);
    await call('get', `/${b}/professionals`, other).expect(404);
    await call('delete', `/${b}/sections/${mine}`, other).expect(404);
    await call('patch', `/${b}/sections/${their}`).send({ name: 'Mine now' }).expect(404);
    await call('delete', `/${b}/sections/${their}`).expect(404);
    await move(b, { item_ids: [item], section_id: their }).expect(404);
    await move(b, { item_ids: [theirItem], section_id: mine }).expect(404);
    // The database refuses it too.
    await expect(
      h.db.sql`UPDATE board_items SET section_id = ${their} WHERE id = ${item}`,
    ).rejects.toThrow(/board_items_section_fkey/);
    const now = await sections(b);
    expect([now.sections.map((s) => s.name), now.unsorted_item_ids]).toEqual([['Wood'], [item]]);
  });

  it('adds one section per room of the project, and nothing the second time', async () => {
    const b = await board();
    expect((await sections(b)).rooms_to_add).toBe(0);
    const [p] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name) VALUES (${ho.userId}, 'Our flat') RETURNING id`;
    const [plan] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_plans (owner_user_id, title, current_version, project_id)
      VALUES (${ho.userId}, 'Ground floor', 1, ${p!.id}) RETURNING id`;
    const scene = {
      rooms: [
        { id: 'r1', name: 'Living', type: 'living' },
        { id: 'r2', name: 'Bedroom 1', type: 'bedroom' },
        { id: 'r3', name: 'bedroom 1', type: 'bedroom' },
      ],
    };
    await h.db.sql`
      INSERT INTO home_plan_versions (plan_id, version, scene, findings, errors, warnings, status, created_by)
      VALUES (${plan!.id}, 1, ${JSON.stringify(scene)}::jsonb, '[]'::jsonb, 0, 0, 'user_edited', ${ho.userId})`;
    await h.db.sql`
      INSERT INTO project_assets (project_id, kind, board_id, source_kind, added_by)
      VALUES (${p!.id}, 'board', ${b}, 'board', ${ho.userId})`;
    await section(b, 'LIVING');
    expect((await sections(b)).rooms_to_add).toBe(1);
    const fill = async () =>
      BoardSections.parse((await call('post', `/${b}/sections/from-rooms`).expect(200)).body);
    const once = await fill();
    expect(once.sections.map((s) => [s.name, s.room_type])).toEqual([
      ['LIVING', null],
      ['Bedroom 1', 'bedroom'],
    ]);
    expect(once.rooms_to_add).toBe(0);
    expect((await fill()).sections).toEqual(once.sections);
    // A project of someone else never lends its rooms.
    await h.db.sql`UPDATE home_projects SET owner_user_id = ${other.userId} WHERE id = ${p!.id}`;
    await h.db.sql`DELETE FROM board_sections WHERE board_id = ${b}`;
    expect((await fill()).sections).toEqual([]);
  });

  it('a board takes 12 sections; one that already has more keeps and orders them (PT-05 FR-7)', async () => {
    const b = await board('Twelve');
    for (let i = 1; i <= 12; i++) await section(b, `Section ${i}`);
    const refused = await call('post', `/${b}/sections`).send({ name: 'Section 13' });
    expect([refused.status, JSON.stringify(refused.body)]).toEqual([
      400,
      expect.stringContaining('too_many'),
    ]);
    await h.db.sql`INSERT INTO board_sections (board_id, name, sort_order)
                   SELECT ${b}, 'Old ' || n, 11 + n FROM generate_series(1, 3) n`;
    const old = (await sections(b)).sections;
    expect(old).toHaveLength(15);
    await call('patch', `/${b}/sections/${old[14]!.id}`)
      .send({ position: 0, name: 'Entrance' })
      .expect(200);
    // Adding the rooms of a project with none changes nothing, so it is not refused.
    await call('post', `/${b}/sections/from-rooms`).expect(200);
    const now = (await sections(b)).sections.map((s) => s.name);
    expect([now.length, now[0]]).toEqual([15, 'Entrance']);
    await call('post', `/${b}/sections`).send({ name: 'One more' }).expect(400);
    await call('post', `/${b}/search`)
      .send({ section_ids: old.map((s) => s.id) })
      .expect(200);
  });

  describe('for the people on a shared board (PT-05 FR-1, FR-7)', () => {
    const SHARED = { ...ON, mvx_board_collab: true, mvx_save_v2: true };
    const join = (b: string, who: Member, role: string) => h.db.sql`
      INSERT INTO board_members (board_id, user_id, role, status, invited_by, accepted_at)
      VALUES (${b}, ${who.userId}, ${role}, 'active', ${ho.userId}, now())
      ON CONFLICT (board_id, user_id) DO UPDATE SET role = excluded.role`;
    const addAs = async (b: string, who: Member, text: string): Promise<string> => {
      const res = await call('post', `/${b}/member-items`, who)
        .set('Idempotency-Key', randomUUID())
        .send(note(text));
      expect(res.status).toBe(201);
      return (res.body as { item: { id: string } }).item.id;
    };

    it('an editor adds, renames, orders and removes sections, and moves only their own items', async () => {
      await overrides(SHARED);
      const b = await board('Shared');
      const theirs = await add(b, note('From the owner'));
      await join(b, other, 'editor');
      const made = async (name: string) =>
        BoardSections.parse(
          (await call('post', `/${b}/sections`, other).send({ name }).expect(200)).body,
        ).sections.find((s) => s.name === name)!.id;
      const kitchenId = await made('Kitchen');
      const bathId = await made('Bath');
      await call('patch', `/${b}/sections/${bathId}`, other)
        .send({ name: 'Bathroom', position: 0 })
        .expect(200);
      expect((await sections(b)).sections.map((s) => s.name)).toEqual(['Bathroom', 'Kitchen']);
      const own = await addAs(b, other, 'Open shelves');
      const to = (ids: string[]) =>
        call('post', `/${b}/items/move`, other).send({ item_ids: ids, section_id: kitchenId });
      await to([own]).expect(200);
      await to([theirs]).expect(404);
      await to([own, theirs]).expect(404);
      await call('post', `/${b}/sections/file-item`, other)
        .send({ item_id: theirs, room_type: 'kitchen' })
        .expect(404);
      const now = await sections(b);
      expect(now.sections.find((s) => s.id === kitchenId)!.item_ids).toEqual([own]);
      expect(now.unsorted_item_ids).toEqual([theirs]);
      // The owner moves anyone's.
      await move(b, { item_ids: [own, theirs], section_id: bathId }).expect(200);
      await call('delete', `/${b}/sections/${kitchenId}`, other).expect(200);
      expect((await sections(b)).sections.map((s) => s.name)).toEqual(['Bathroom']);
    });

    it('viewers and commenters only read them; strangers, and everyone once it is off, read 404', async () => {
      await overrides(SHARED);
      const b = await board('Read only');
      const s = await section(b, 'Wood');
      for (const role of ['viewer', 'commenter']) {
        await join(b, other, role);
        const seen = await call('get', `/${b}/sections`, other).expect(200);
        expect(BoardSections.parse(seen.body).sections.map((x) => x.name)).toEqual(['Wood']);
        await call('post', `/${b}/sections`, other).send({ name: 'Mine' }).expect(403);
        await call('patch', `/${b}/sections/${s}`, other).send({ name: 'Mine' }).expect(403);
        await call('delete', `/${b}/sections/${s}`, other).expect(403);
      }
      await call('get', `/${b}/sections`, pro).expect(404);
      await join(b, other, 'editor');
      await overrides({ ...SHARED, mvx_board_collab: false });
      await call('get', `/${b}/sections`, other).expect(404);
      await call('post', `/${b}/sections`, other).send({ name: 'Mine' }).expect(404);
    });
  });

  it('the collage takes pictures in section order, then unsorted, and stops at four', async () => {
    const b = await board();
    expect((await sections(b)).collage).toEqual([]);
    const loose = await add(b, idea(bedroom, 0));
    await add(b, note('No picture'));
    const cooked = await add(b, idea(kitchen, 0));
    expect((await sections(b)).collage.map((c) => c.item_id)).toEqual([loose, cooked]);
    await move(b, { item_ids: [cooked], section_id: await section(b, 'Kitchen') }).expect(200);
    expect((await sections(b)).collage.map((c) => [c.item_id, c.section_name])).toEqual([
      [cooked, 'Kitchen'],
      [loose, null],
    ]);
    for (const x of [idea(bedroom, 1), idea(kitchen, 1), idea(farKitchen, 0)]) await add(b, x);
    expect((await sections(b)).collage).toHaveLength(4);
  });
});

describe('search inside a board', () => {
  it('finds words in notes, names and titles, only on this board, and takes % as a letter', async () => {
    const b = await board();
    const elsewhere = await board('Second');
    await add(elsewhere, note('Teak door'));
    const teak = await add(b, note('Teak swing by the window'));
    const sand = await add(b, {
      kind: 'colour_swatch',
      swatch: { hex: '#eae4d8', name: 'Limewash sand' },
    });
    const photo = await add(b, idea(kitchen));
    expect(await search(b, { q: 'teak' })).toEqual([teak]);
    expect(await search(b, { q: 'limewash' })).toEqual([sand]);
    expect(await search(b, { q: 'bright kitchen' })).toEqual([photo]);
    expect(await search(b, { q: '%' })).toEqual([]);
    expect(await search(b, {})).toEqual([teak, sand, photo]);
  });

  it('finds an item by its section and by what was liked about it (PT-06 FR-8)', async () => {
    const b = await board();
    const filed = await add(b, note('Brass handles'));
    const photo = await add(b, idea(kitchen));
    const s = await section(b, 'Utility corner');
    await move(b, { item_ids: [filed], section_id: s }).expect(200);
    await call('patch', `/${b}/items/${photo}`)
      .send({ liked_aspects: ['layout'] })
      .expect(200);
    expect(await search(b, { q: 'utility' })).toEqual([filed]);
    expect(await search(b, { q: 'layout' })).toEqual([photo]);
  });

  it('narrows by kind, section and measured colour together', async () => {
    const b = await board();
    const n = await add(b, note('Teak'));
    const photo = await add(b, idea(bedroom));
    const s = await section(b, 'Wood');
    await move(b, { item_ids: [photo], section_id: s }).expect(200);
    const [tag] = await h.db.sql<{ id: string; slug: string; name: string }[]>`
      SELECT id, slug, name FROM tags WHERE kind = 'colour_family' ORDER BY slug LIMIT 1`;
    await h.db.sql`
      INSERT INTO file_colour_families (file_id, tag_id, share)
      SELECT file_id, ${tag!.id}, 0.5 FROM portfolio_images WHERE id = ${bedroom.images[0]!.id}
      ON CONFLICT DO NOTHING`;
    expect(await search(b, { kinds: ['idea'] })).toEqual([photo]);
    expect(await search(b, { section_ids: [null] })).toEqual([n]);
    expect(await search(b, { section_ids: [null, s] })).toEqual(
      [photo, n].sort((x) => (x === n ? -1 : 1)),
    );
    expect(await search(b, { colour_families: [tag!.slug] })).toEqual([photo]);
    expect(await search(b, { colour_families: [tag!.slug], kinds: ['note'] })).toEqual([]);
    const f = BoardFacets.parse((await call('get', `/${b}/facets`).expect(200)).body);
    expect(f.colour_families).toEqual([
      { slug: tag!.slug, label: tag!.name, count: 1, item_ids: [photo] },
    ]);
  });
});

describe('what shares the board', () => {
  const ideas = async (b: string) =>
    BoardIdeas.parse((await call('get', `/${b}/ideas`).expect(200)).body);
  const people = async (b: string) =>
    BoardProfessionals.parse((await call('get', `/${b}/professionals`).expect(200)).body);

  it('a board with no style or room gets nothing, never the whole feed', async () => {
    const b = await board();
    await add(b, note('Teak'));
    expect(await ideas(b)).toMatchObject({
      applied: { styles: [], rooms: [] },
      ideas: [],
      designs: [],
      next_cursor: null,
    });
    expect((await people(b)).data).toEqual([]);
  });

  it('a draft style is not named; the room still finds ideas', async () => {
    const b = await board();
    await add(b, idea(kitchen, 0));
    await h.db.sql`UPDATE styles SET status = 'draft' WHERE slug = ${styles[1]!.slug}`;
    const r = await ideas(b);
    expect(r.applied).toEqual({ styles: [], rooms: ['kitchen'] });
    expect(r.ideas.map((i) => i.id)).toContain(farKitchen.images[0]!.id);
    await h.db.sql`UPDATE styles SET status = 'active' WHERE slug = ${styles[1]!.slug}`;
  });

  it('ideas share the room and style, and what is already saved is left out', async () => {
    const b = await board();
    await add(b, idea(kitchen, 0));
    const r = await ideas(b);
    expect(r.applied).toEqual({ styles: [styles[1]!.slug], rooms: ['kitchen'] });
    const got = r.ideas.map((i) => i.id);
    expect(got).toContain(farKitchen.images[0]!.id);
    expect(got).not.toContain(kitchen.images[0]!.id);
    for (const i of [...bedroom.images]) expect(got).not.toContain(i.id);
  });

  it("designs share the room, skip what is saved, and keep the member's own choice", async () => {
    await overrides({ ...ON, studio: true });
    const saved = await libraryDesign('Saved pooja', 'pooja');
    const same = await libraryDesign('Quiet pooja', 'pooja');
    const apart = await libraryDesign('Plain bath', 'bathroom');
    const b = await board();
    await add(b, { kind: 'library_design', design_id: saved });
    const r = await ideas(b);
    expect(r.applied).toEqual({ styles: [], rooms: ['pooja'] });
    const got = r.designs.map((d) => d.id);
    expect(got).toContain(same);
    expect(got).not.toContain(saved);
    expect(got).not.toContain(apart);
    await h.db
      .sql`INSERT INTO studio_hidden (user_id, item_kind, item_id) VALUES (${ho.userId}, 'design', ${same})`;
    expect((await ideas(b)).designs.map((d) => d.id)).not.toContain(same);
    await h.db.sql`DELETE FROM studio_hidden WHERE user_id = ${ho.userId}`;
    expect((await ideas(b)).designs.map((d) => d.id)).toContain(same);
    const real = (on: boolean) =>
      request(k.server())
        .put('/api/v1/studio/preferences')
        .set(bearer(ho.token))
        .send({ real_projects_only: on })
        .expect(200);
    await real(true);
    expect((await ideas(b)).designs).toEqual([]);
    await real(false);
  });

  it('professionals are verified, named with the reason, most in common first', async () => {
    const b = await board();
    await add(b, idea(kitchen, 0));
    await add(b, idea(bedroom, 0));
    const r = await people(b);
    expect(r.narrowed_to_city).toBeNull();
    const mine = r.data.filter((d) => [pro.proId, far.proId].includes(d.professional.id));
    expect(mine.map((d) => [d.professional.id, d.reasons])).toEqual([
      [pro.proId, { styles: styles.map((s) => s.name), rooms: ['bedroom', 'kitchen'] }],
      [far.proId, { styles: [styles[1]!.name], rooms: ['kitchen'] }],
    ]);
    await h.db
      .sql`UPDATE professionals SET verification_status = 'suspended' WHERE id = ${far.proId}`;
    expect((await people(b)).data.map((d) => d.professional.id)).not.toContain(far.proId);
    await h.db
      .sql`UPDATE professionals SET verification_status = 'verified' WHERE id = ${far.proId}`;
  });

  it('a block hides the person, their ideas, and what their saved work said', async () => {
    const b = await board();
    await add(b, idea(farKitchen, 0));
    expect((await people(b)).data.map((d) => d.professional.id)).toContain(far.proId);
    await h.db
      .sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${far.userId}, ${ho.userId})`;
    const f = BoardFacets.parse((await call('get', `/${b}/facets`).expect(200)).body);
    expect([f.styles, f.rooms]).toEqual([[], []]);
    expect((await people(b)).data).toEqual([]);
    // Another item brings the kitchen back; the blocked person still does not show.
    await add(b, idea(kitchen, 0));
    expect((await people(b)).data.map((d) => d.professional.id)).toContain(pro.proId);
    expect((await people(b)).data.map((d) => d.professional.id)).not.toContain(far.proId);
    await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${far.userId}`;
  });
});
