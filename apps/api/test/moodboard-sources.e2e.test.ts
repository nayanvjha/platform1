import { randomUUID } from 'node:crypto';
import {
  CanvasDocument,
  CanvasDocumentFull,
  CanvasOpResult,
  CLIENT_FEATURE,
  CanvasImportList,
  ErrorEnvelope,
  HEADER,
  HomeProjectDetail,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * MB-03 on the real AppModule: everything added to a moodboard says where it came from and what it was
 * called there; when that is deleted the item stays and a client that asked is told; the small picture
 * of a candidate follows the same rights as adding it.
 */
let h: Harness;
let owner: { token: string; userId: string };
let stranger: { token: string; userId: string };
let project: string;
let doc: string;
let strangerDoc: string;
let board: string;
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const post = (t: string, p: string, b: object = {}, key?: string) => {
  const r = request(server()).post(`/api/v1${p}`).set(bearer(t));
  return (key ? r.set('Idempotency-Key', key) : r).send(b);
};
const get = (t: string, p: string) => request(server()).get(`/api/v1${p}`).set(bearer(t));

async function photo(ownerId: string): Promise<string> {
  const f = randomUUID();
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256, scan_status, moderation_status, exif_stripped, upload_completed_at, variants)
    VALUES (${f}, ${ownerId}, 'board_photo', 'private', ${`files/${f}/x.jpg`}, 'image/jpeg', 10, 1200, 900, ${'b'.repeat(64)}, 'clean', 'pending', true, now(),
            ${JSON.stringify({ display: `files/${f}/display.jpg`, thumb: `files/${f}/thumb.jpg` })}::jsonb)`;
  return f;
}
async function saved(cols: { label?: string; file?: string; swatch?: object }): Promise<string> {
  const kind = cols.swatch ? 'colour_swatch' : cols.file ? 'own_photo' : 'label';
  const [i] = await h.db.sql<{ id: string }[]>`
    INSERT INTO board_items (board_id, kind, added_by_user_id, label_text, file_id, swatch)
    VALUES (${board}, ${kind}::board_item_kind, ${owner.userId}, ${cols.label ?? null}, ${cols.file ?? null},
            ${cols.swatch ? JSON.stringify(cols.swatch) : null}::jsonb) RETURNING id`;
  return i!.id;
}
const place = async (body: object) =>
  CanvasOpResult.parse(
    (
      await post(owner.token, `/canvas/documents/${doc}/import`, { x: 0, y: 0, ...body }).expect(
        201,
      )
    ).body,
  ).elements[0]!;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  const make = memberFactory(h, '97568');
  owner = await make('Asha Rao', 'homeowner');
  stranger = await make('Neha Jain', 'homeowner');
  for (const f of [
    'plan_studio',
    'project_spine',
    'canvas_web',
    'canvas_phone',
    'canvas_interior_tools',
  ])
    await setFlag(`features.${f}`, true);
  await setFlag('features.mvx_moodboard_imports', true);
  const own = async (token: string) => {
    const p = HomeProjectDetail.parse(
      (await post(token, '/home-projects', { name: 'Our flat' }).expect(201)).body,
    ).id;
    const d = CanvasDocument.parse(
      (
        await post(
          token,
          '/canvas/documents',
          { title: 'Living room', home_project_id: p },
          randomUUID(),
        ).expect(201)
      ).body,
    ).id;
    return { p, d };
  };
  const mine = await own(owner.token);
  project = mine.p;
  doc = mine.d;
  strangerDoc = (await own(stranger.token)).d;
  const [b] = await h.db.sql<{ id: string }[]>`
    INSERT INTO boards (owner_user_id, name) VALUES (${owner.userId}, 'Ideas') RETURNING id`;
  board = b!.id;
});
afterAll(async () => {
  await h?.close();
});

describe('where an item came from', () => {
  it('a saved picture, a saved colour, a saved label and a catalogue colour all keep their source', async () => {
    const pic = await saved({ file: await photo(owner.userId), label: 'Sage kitchen' });
    expect((await place({ source: 'board_item', item_id: pic })).props.source).toEqual({
      kind: 'board_item',
      id: pic,
      title: 'Sage kitchen',
    });
    const colour = await saved({ swatch: { hex: '#A3B18A', name: 'Sage' } });
    expect((await place({ source: 'board_item', item_id: colour })).props.source).toEqual({
      kind: 'board_item',
      id: colour,
    });
    const label = await saved({ label: 'Kitchen' });
    expect((await place({ source: 'board_item', item_id: label })).props.source).toMatchObject({
      kind: 'board_item',
      id: label,
    });
    const [f] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_finishes (slug, label, family, tone, swatch_hex)
      VALUES ('mb03-oak', 'Natural oak', 'wood', 'light', '#C8A27A') RETURNING id`;
    expect((await place({ source: 'catalogue_finish', finish_id: f!.id })).props.source).toEqual({
      kind: 'catalogue_finish',
      id: f!.id,
      title: 'Natural oak',
    });
  });

  it('colours read from a photo say which photo', async () => {
    const f = await photo(owner.userId);
    await h.db.sql`
      INSERT INTO file_features (file_id, dominant_colours)
      VALUES (${f}, ${JSON.stringify([
        { hex: '#f0ead6', weight: 0.5 },
        { hex: '#8a6d3b', weight: 0.3 },
        { hex: '#1a3830', weight: 0.2 },
      ])}::jsonb)`;
    const r = CanvasOpResult.parse(
      (
        await post(owner.token, `/canvas/documents/${doc}/import`, {
          source: 'palette',
          file_id: f,
          x: 0,
          y: 0,
        }).expect(201)
      ).body,
    );
    expect(r.elements.length).toBeGreaterThan(1);
    for (const e of r.elements) expect(e.props.source).toEqual({ kind: 'upload', id: f });
  });

  it('a plan picture says which plan', async () => {
    const [p] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_plans (owner_user_id, title) VALUES (${owner.userId}, 'Ground floor') RETURNING id`;
    const f = await photo(owner.userId);
    await h.db.sql`UPDATE files SET purpose = 'canvas_asset' WHERE id = ${f}`;
    const el = await place({ source: 'plan_snapshot', plan_id: p!.id, file_id: f });
    expect(el.props.source).toEqual({ kind: 'plan', id: p!.id, title: 'Ground floor' });
  });

  it('with the switch off an import is exactly as it was', async () => {
    await setFlag('features.mvx_moodboard_imports', false);
    try {
      const colour = await saved({ swatch: { hex: '#A3B18A', name: 'Sage' } });
      expect((await place({ source: 'board_item', item_id: colour })).props).toEqual({
        hex: '#a3b18a',
        name: 'Sage',
      });
    } finally {
      await setFlag('features.mvx_moodboard_imports', true);
    }
  });
});

describe('when the source is deleted', () => {
  it('the item stays, and only a client that asked is told', async () => {
    const kept = await saved({ file: await photo(owner.userId) });
    const gone = await saved({ file: await photo(owner.userId) });
    const [asset] = await h.db.sql<{ id: string }[]>`
      INSERT INTO project_assets (project_id, kind, file_id, title, source_kind, added_by)
      VALUES (${project}, 'file', ${await photo(owner.userId)}, 'East wall', 'upload', ${owner.userId}) RETURNING id`;
    const a = await place({ source: 'board_item', item_id: kept });
    const b = await place({ source: 'board_item', item_id: gone });
    const c = await place({ source: 'project_asset', asset_id: asset!.id });
    expect(c.props.source).toMatchObject({ title: 'East wall' });
    await h.db.sql`DELETE FROM board_items WHERE id = ${gone}`;
    await h.db.sql`UPDATE project_assets SET deleted_at = now() WHERE id = ${asset!.id}`;

    const read = async (asked: boolean) => {
      const r = get(owner.token, `/canvas/documents/${doc}`);
      if (asked) r.set(HEADER.clientFeatures, CLIENT_FEATURE.sourceRemoved);
      return CanvasDocumentFull.parse((await r.expect(200)).body);
    };
    const now = await read(true);
    expect(now.elements.map((e) => e.id)).toEqual(expect.arrayContaining([a.id, b.id, c.id]));
    const told = (now.notices ?? []).filter((n) => n.reason === 'source_removed');
    expect(told.map((n) => n.element_id).sort()).toEqual([b.id, c.id].sort());

    const old = await read(false);
    expect((old.notices ?? []).filter((n) => n.reason === 'source_removed')).toEqual([]);
    expect(old.elements).toHaveLength(now.elements.length);
  });
});

// MB-03 AC-7: three saved pictures, each removed after it was placed: the picture stays and is served.
describe('the picture outlives its save (AC-7)', () => {
  it.each([1, 2, 3])(
    'keeps and serves the image after the save is removed (%i of 3)',
    async (n) => {
      const file = await photo(owner.userId);
      const save = await saved({ file, label: `Fixture save ${n}` });
      const element = await place({ source: 'board_item', item_id: save });
      expect(element.props.file_id).toBe(file);
      await h.db.sql`DELETE FROM board_items WHERE id = ${save}`;
      const full = CanvasDocumentFull.parse(
        (await get(owner.token, `/canvas/documents/${doc}`).expect(200)).body,
      );
      expect(full.elements.find((e) => e.id === element.id)!.props.file_id).toBe(file);
      await get(owner.token, `/canvas/documents/${doc}/files/${file}?variant=display`).expect(302);
      const [row] = await h.db.sql<{ deleted: boolean }[]>`
      SELECT deleted_at IS NOT NULL AS deleted FROM files WHERE id = ${file}`;
      expect(row!.deleted).toBe(false);
    },
  );
});

describe('searching what can be added', () => {
  it("looks in names and boards, takes % and _ as written, and never in someone else's saves", async () => {
    const teal = await saved({ label: 'Teal 50% wash' });
    const find = async (t: string, d: string, tab: string, q: string) =>
      CanvasImportList.parse(
        (
          await get(
            t,
            `/canvas/documents/${d}/import-candidates?tab=${tab}&q=${encodeURIComponent(q)}`,
          ).expect(200)
        ).body,
      ).data.map((c) => c.id);
    expect(await find(owner.token, doc, 'boards', 'teal')).toEqual([teal]);
    expect(await find(owner.token, doc, 'boards', '50%')).toEqual([teal]);
    expect(await find(owner.token, doc, 'boards', '_')).toEqual([]);
    expect(await find(stranger.token, strangerDoc, 'boards', 'teal')).toEqual([]);
    const oak = CanvasImportList.parse(
      (
        await get(
          owner.token,
          `/canvas/documents/${doc}/import-candidates?tab=catalogue&q=natural%20oak`,
        ).expect(200)
      ).body,
    ).data;
    expect(oak.length).toBeGreaterThan(0);
    for (const c of oak) expect(c.title.toLowerCase()).toContain('natural oak');
    expect(await find(owner.token, doc, 'catalogue', 'no such thing')).toEqual([]);
  });
});

// MB-08 FR-1: what "Suggest with Tatva AI" starts with.
it("a room's saves in this project come first, the newest first; without a room it is as before", async () => {
  const board_ = async (name: string, room: string | null, inProject: boolean) => {
    const [b] = await h.db.sql<{ id: string }[]>`
      INSERT INTO boards (owner_user_id, name, room_type)
      VALUES (${owner.userId}, ${name}, ${room}::room_type) RETURNING id`;
    if (inProject)
      await h.db.sql`
        INSERT INTO project_assets (project_id, kind, board_id, source_kind, added_by)
        VALUES (${project}, 'board', ${b!.id}, 'board', ${owner.userId})`;
    return b!.id;
  };
  const add = async (at: string, age: number, words = false) => {
    const [i] = await h.db.sql<{ id: string }[]>`
      INSERT INTO board_items (board_id, kind, swatch, note_text, added_by_user_id, created_at)
      VALUES (${at}, ${words ? 'note' : 'colour_swatch'}::board_item_kind,
              ${words ? null : JSON.stringify({ hex: '#a3b18a', name: 'Sage' })}::jsonb,
              ${words ? 'Ask the carpenter' : null}, ${owner.userId},
              now() + interval '1 day' - make_interval(mins => ${age})) RETURNING id`;
    return i!.id;
  };
  const here = await board_('Our bedroom', 'bedroom', true);
  const elsewhere = await board_('Bedrooms I like', 'bedroom', false);
  const kitchen = await board_('Our kitchen', 'kitchen', true);
  const old = await add(here, 90);
  const fresh = await add(here, 30);
  const note = await add(here, 1, true);
  const other = await add(elsewhere, 5);
  const newest = await add(kitchen, 2);
  const list = async (more: string) =>
    CanvasImportList.parse(
      (
        await get(
          owner.token,
          `/canvas/documents/${doc}/import-candidates?tab=boards${more}`,
        ).expect(200)
      ).body,
    ).data.map((c) => c.id);
  const mine = [old, fresh, note, other, newest];
  const asked = await list('&room=bedroom');
  expect(asked.slice(0, 4)).toEqual([fresh, old, other, newest]);
  expect(asked).toContain(note);
  expect(asked.indexOf(note)).toBeGreaterThan(3);
  // The same list, only in another order.
  expect((await list('')).filter((i) => mine.includes(i)).sort()).toEqual([...mine].sort());
  await get(owner.token, `/canvas/documents/${doc}/import-candidates?tab=boards&room=attic`).expect(
    400,
  );
});

describe('the small picture of a candidate', () => {
  const thumb = (t: string, d: string, id: string, source = 'board_item') =>
    get(t, `/canvas/documents/${d}/import-candidates/${source}/${id}/thumb`);

  it('shows the owner their own, and nobody else', async () => {
    const f = await photo(owner.userId);
    const mine = await saved({ file: f });
    const r = await thumb(owner.token, doc, mine).expect(302);
    expect(r.headers.location).toContain(`files/${f}/thumb.jpg`);
    expect(r.headers['cache-control']).toBe('private, no-store');
    await thumb(stranger.token, strangerDoc, mine).expect(404);
    await thumb(stranger.token, doc, mine).expect(404);
    await thumb(stranger.token, strangerDoc, f, 'upload').expect(404);
  });

  it('answers 404 for something with no picture, and FEATURE_OFF while off', async () => {
    const colour = await saved({ swatch: { hex: '#A3B18A', name: 'Sage' } });
    await thumb(owner.token, doc, colour).expect(404);
    await setFlag('features.mvx_moodboard_imports', false);
    expect(codeOf((await thumb(owner.token, doc, colour).expect(404)).body)).toBe('FEATURE_OFF');
    await setFlag('features.mvx_moodboard_imports', true);
  });
});
