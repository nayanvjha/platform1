import { randomUUID } from 'node:crypto';
import {
  AddBoardItemResult,
  BoardDetail,
  CanvasDocumentFull,
  CanvasDocumentList,
  ErrorEnvelope,
  HomeProjectDetail,
  MoodboardFromBoardResult,
  MoodboardList,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * MB-01 (`mvx_moodboard_entry`): one Moodboard entry. `GET /canvas/documents?include=boards` lists
 * old boards that are not moodboards yet beside the documents (the plain list stays exactly as it
 * was); `POST /canvas/documents/from-board` makes the board's moodboard once, keeps every placement
 * whose item is still there, lists the rest, never changes the board and is only for its owner.
 */
let h: Harness;
let owner: { token: string; userId: string };
let stranger: { token: string; userId: string };
const PREFIX = '97591';
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const as = (t: string) => ({
  get: (p: string) => request(server()).get(`/api/v1${p}`).set(bearer(t)),
  /** As a phone that can read the card label and the names of items left behind. */
  newer: (p: string, b?: object) => {
    const r = b
      ? request(server()).post(`/api/v1${p}`).send(b)
      : request(server()).get(`/api/v1${p}`);
    return r.set(bearer(t)).set('x-tatva-client-features', 'moodboard_cards');
  },
  post: (p: string, b: object = {}, key?: string) => {
    const r = request(server()).post(`/api/v1${p}`).set(bearer(t));
    return (key ? r.set('Idempotency-Key', key) : r).send(b);
  },
  put: (p: string, b: object) => request(server()).put(`/api/v1${p}`).set(bearer(t)).send(b),
});

async function board(token: string, name: string) {
  return BoardDetail.parse(
    (await as(token).post('/boards', { name }, randomUUID()).expect(201)).body,
  );
}
async function add(token: string, boardId: string, body: object) {
  return AddBoardItemResult.parse(
    (await as(token).post(`/boards/${boardId}/items`, body, randomUUID()).expect(201)).body,
  ).item;
}
let seq = 0;
const at = (itemId: string, x: number) => ({
  id: `p_${String(seq++).padStart(10, '0')}`,
  kind: 'item',
  item_id: itemId,
  x,
  y: 40,
  w: 120,
  h: 120,
  crop: null,
  keep_proportions: true,
  caption: false,
});

/** A board with six notes and swatches laid out on its page, plus a label. */
async function arranged(token: string, name = 'Living room') {
  const b = await board(token, name);
  const items = [];
  for (let i = 0; i < 3; i++)
    items.push(await add(token, b.id, { kind: 'note', note_text: `Keep the teak swing ${i}` }));
  for (const hex of ['#eae4d8', '#7d5d2e', '#6f7358'])
    items.push(
      await add(token, b.id, { kind: 'colour_swatch', swatch: { hex, name: `Tone ${hex}` } }),
    );
  const placements = [
    ...items.map((it, i) => at(it.id, 20 + i * 130)),
    {
      id: `p_${String(seq++).padStart(10, '0')}`,
      kind: 'label',
      text: 'Living room, Sector 56',
      font: 'spectral',
      size: 'title',
      colour: 'ink',
      align: 'left',
      x: 40,
      y: 400,
      w: 400,
      h: 40,
      caption: false,
    },
  ];
  await as(token)
    .put(`/boards/${b.id}/canvas`, {
      base_version: 0,
      orientation: 'landscape',
      background: 'ivory',
      placements,
    })
    .expect(200);
  return { board: b, items, placements };
}

const boardChecksum = async (boardId: string) => {
  const [r] = await h.db.sql<{ sum: string }[]>`
    SELECT md5(
      (SELECT row_to_json(b)::text FROM (SELECT id, name, room_type, deleted_at FROM boards WHERE id = ${boardId}) b) ||
      coalesce((SELECT string_agg(row_to_json(i)::text, '|' ORDER BY i.id) FROM board_items i WHERE i.board_id = ${boardId}), '') ||
      coalesce((SELECT row_to_json(c)::text FROM (SELECT placements, version FROM board_canvases WHERE board_id = ${boardId}) c), '')
    ) AS sum`;
  return r!.sum;
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  const make = memberFactory(h, PREFIX);
  owner = await make('Meera Iyer', 'homeowner');
  stranger = await make('Arjun Nair', 'homeowner');
  await setFlag('features.boards', true);
  await setFlag('features.plan_studio', true);
  await setFlag('features.project_spine', true);
  await setFlag('features.canvas_web', true);
  await setFlag('features.canvas_phone', true);
  await setFlag('features.canvas_interior_tools', true);
  await setFlag('features.mvx_moodboard_entry', true);
});
afterAll(async () => {
  await h?.close();
});

describe('from-board', () => {
  it('switch off answers 404 FEATURE_OFF and the list ignores include', async () => {
    const { board: b } = await arranged(owner.token, 'Off board');
    await setFlag('features.mvx_moodboard_entry', false);
    try {
      expect(
        codeOf(
          (
            await as(owner.token)
              .post('/canvas/documents/from-board', { board_id: b.id })
              .expect(404)
          ).body,
        ),
      ).toBe('FEATURE_OFF');
      const list = (await as(owner.token).get('/canvas/documents?include=boards').expect(200)).body;
      expect(list.board_stubs).toBeUndefined();
      CanvasDocumentList.parse(list);
    } finally {
      await setFlag('features.mvx_moodboard_entry', true);
    }
  });

  it('makes the moodboard once with every placement, and leaves the board unchanged', async () => {
    const { board: b, items } = await arranged(owner.token, 'Bedroom');
    const before = await boardChecksum(b.id);
    const first = MoodboardFromBoardResult.parse(
      (await as(owner.token).post('/canvas/documents/from-board', { board_id: b.id }).expect(200))
        .body,
    );
    expect(first.created).toBe(true);
    expect(first.skipped).toEqual([]);
    // AC-3: three more taps, one document.
    for (let i = 0; i < 3; i++) {
      const again = MoodboardFromBoardResult.parse(
        (await as(owner.token).post('/canvas/documents/from-board', { board_id: b.id }).expect(200))
          .body,
      );
      expect(again).toEqual({ document_id: first.document_id, created: false, skipped: [] });
    }
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM canvas_documents WHERE source_board_id = ${b.id}`;
    expect(n!.n).toBe(1);
    // AC-5: the board, its items and its page are as they were.
    expect(await boardChecksum(b.id)).toBe(before);

    const doc = CanvasDocumentFull.parse(
      (await as(owner.token).get(`/canvas/documents/${first.document_id}`).expect(200)).body,
    );
    expect(doc.document.kind).toBe('board_a4');
    expect(doc.document.title).toBe('Bedroom');
    const types = doc.elements.map((e) => e.type).sort();
    // One page frame, 3 notes as sticky notes, 3 swatches and the label as text.
    expect(types).toEqual([
      'frame',
      'sticky',
      'sticky',
      'sticky',
      'swatch',
      'swatch',
      'swatch',
      'text',
    ]);
    const swatch = doc.elements.find((e) => e.type === 'swatch')!;
    expect(swatch.props).toMatchObject({ hex: '#eae4d8', name: 'Tone #eae4d8' });
    expect(doc.elements.find((e) => e.type === 'text')!.props).toMatchObject({
      text: 'Living room, Sector 56',
      font: 'display',
      size: 'l',
    });
    const note = doc.elements.find((e) => e.type === 'sticky')!;
    expect(String(note.props.text)).toMatch(/^Keep the teak swing/);
    expect(items).toHaveLength(6);
  });

  it('lists placements whose item has gone, and keeps the rest', async () => {
    const { board: b, items, placements } = await arranged(owner.token, 'Kitchen');
    await h.db.sql`DELETE FROM board_items WHERE id = ${items[0]!.id}`;
    const r = MoodboardFromBoardResult.parse(
      (await as(owner.token).post('/canvas/documents/from-board', { board_id: b.id }).expect(200))
        .body,
    );
    expect(r.skipped).toEqual([{ placement_id: placements[0]!.id, reason: 'item_gone' }]);
    const doc = CanvasDocumentFull.parse(
      (await as(owner.token).get(`/canvas/documents/${r.document_id}`).expect(200)).body,
    );
    expect(doc.elements).toHaveLength(1 + 5 + 1);
  });

  it('a photo item becomes a picture with its crop; an item that may not be shown is skipped', async () => {
    const b = await board(owner.token, 'Photos');
    const f = randomUUID();
    await h.db.sql`
      INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height,
        sha256, scan_status, moderation_status, exif_stripped, upload_completed_at, variants)
      VALUES (${f}, ${owner.userId}, 'canvas_asset', 'private', ${`files/${f}/x.jpg`}, 'image/jpeg', 10, 1200, 900,
        ${'d'.repeat(64)}, 'clean', 'pending', true, now(), ${JSON.stringify({ display: `files/${f}/d.jpg` })}::jsonb)`;
    const [photo] = await h.db.sql<{ id: string }[]>`
      INSERT INTO board_items (board_id, kind, file_id, added_by_user_id, sort_order)
      VALUES (${b.id}, 'own_photo', ${f}, ${owner.userId}, 0) RETURNING id`;
    // An idea whose picture has been erased: nothing left that may be shown.
    const [gone] = await h.db.sql<{ id: string }[]>`
      INSERT INTO board_items (board_id, kind, added_by_user_id, sort_order)
      VALUES (${b.id}, 'idea', ${owner.userId}, 1) RETURNING id`;
    const pPhoto = { ...at(photo!.id, 30), crop: { t: 0, r: 0.1, b: 0, l: 0.1 } };
    const pGone = at(gone!.id, 200);
    await h.db.sql`
      INSERT INTO board_canvases (board_id, orientation, background, placements, version)
      VALUES (${b.id}, 'landscape', 'ivory', ${JSON.stringify([pPhoto, pGone])}::jsonb, 1)`;
    const r = MoodboardFromBoardResult.parse(
      (await as(owner.token).post('/canvas/documents/from-board', { board_id: b.id }).expect(200))
        .body,
    );
    expect(r.skipped).toEqual([{ placement_id: pGone.id, reason: 'unavailable' }]);
    const doc = CanvasDocumentFull.parse(
      (await as(owner.token).get(`/canvas/documents/${r.document_id}`).expect(200)).body,
    );
    const pic = doc.elements.find((e) => e.type === 'image')!;
    expect(pic.file_id).toBe(f);
    expect(pic).toMatchObject({ x: 30, y: 40, w: 120, h: 120 });
    expect(pic.props).toMatchObject({
      board_item_id: photo!.id,
      crop: { t: 0, r: 0.1, b: 0, l: 0.1 },
      source: { kind: 'board_item', id: photo!.id },
    });
  });

  it('with the interior tools off, notes and swatches still carry over', async () => {
    await setFlag('features.canvas_interior_tools', false);
    try {
      const { board: b } = await arranged(owner.token, 'Plain');
      const r = MoodboardFromBoardResult.parse(
        (await as(owner.token).post('/canvas/documents/from-board', { board_id: b.id }).expect(200))
          .body,
      );
      expect(r.skipped).toEqual([]);
      const doc = CanvasDocumentFull.parse(
        (await as(owner.token).get(`/canvas/documents/${r.document_id}`).expect(200)).body,
      );
      expect(doc.elements.filter((e) => e.type === 'sticky')).toHaveLength(3);
    } finally {
      await setFlag('features.canvas_interior_tools', true);
    }
  });

  it('lays out a board that was never arranged in a grid', async () => {
    const b = await board(owner.token, 'Balcony');
    await add(owner.token, b.id, { kind: 'note', note_text: 'Hanging planters' });
    await add(owner.token, b.id, {
      kind: 'colour_swatch',
      swatch: { hex: '#6f7358', name: 'Olive' },
    });
    const r = MoodboardFromBoardResult.parse(
      (await as(owner.token).post('/canvas/documents/from-board', { board_id: b.id }).expect(200))
        .body,
    );
    const doc = CanvasDocumentFull.parse(
      (await as(owner.token).get(`/canvas/documents/${r.document_id}`).expect(200)).body,
    );
    expect(doc.elements.map((e) => e.type).sort()).toEqual(['frame', 'sticky', 'swatch']);
    const frame = doc.elements.find((e) => e.type === 'frame')!;
    for (const e of doc.elements.filter((x) => x.parent_id === frame.id))
      expect(e.x + e.w).toBeLessThanOrEqual(frame.w);
  });

  it('a stranger, a deleted board and an unknown board answer 404 BOARD_NOT_FOUND', async () => {
    const { board: b } = await arranged(owner.token, 'Private');
    for (const [token, id] of [
      [stranger.token, b.id],
      [owner.token, randomUUID()],
    ] as const)
      expect(
        codeOf(
          (await as(token).post('/canvas/documents/from-board', { board_id: id }).expect(404)).body,
        ),
      ).toBe('BOARD_NOT_FOUND');
    await h.db.sql`UPDATE boards SET deleted_at = now() WHERE id = ${b.id}`;
    expect(
      codeOf(
        (await as(owner.token).post('/canvas/documents/from-board', { board_id: b.id }).expect(404))
          .body,
      ),
    ).toBe('BOARD_NOT_FOUND');
  });

  it('a deleted moodboard lets its board make a fresh one', async () => {
    const { board: b } = await arranged(owner.token, 'Study');
    const first = MoodboardFromBoardResult.parse(
      (await as(owner.token).post('/canvas/documents/from-board', { board_id: b.id }).expect(200))
        .body,
    );
    await request(server())
      .delete(`/api/v1/canvas/documents/${first.document_id}`)
      .set(bearer(owner.token))
      .expect(204);
    const second = MoodboardFromBoardResult.parse(
      (await as(owner.token).post('/canvas/documents/from-board', { board_id: b.id }).expect(200))
        .body,
    );
    expect(second.created).toBe(true);
    expect(second.document_id).not.toBe(first.document_id);
  });

  it('files the moodboard in the project its board belongs to', async () => {
    const projectId = HomeProjectDetail.parse(
      (await as(owner.token).post('/home-projects', { name: 'Our flat' }).expect(201)).body,
    ).id;
    const { board: b } = await arranged(owner.token, 'Dining');
    await h.db.sql`
      INSERT INTO project_assets (project_id, kind, board_id, title, source_kind, added_by)
      VALUES (${projectId}, 'board', ${b.id}, 'Dining', 'board', ${owner.userId})`;
    const r = MoodboardFromBoardResult.parse(
      (await as(owner.token).post('/canvas/documents/from-board', { board_id: b.id }).expect(200))
        .body,
    );
    const doc = CanvasDocumentFull.parse(
      (await as(owner.token).get(`/canvas/documents/${r.document_id}`).expect(200)).body,
    );
    expect(doc.document.project_id).toBe(projectId);
  });
});

describe('list include=boards', () => {
  it('names what was left behind and marks Tatva AI, only for an app that can read it', async () => {
    await h.valkey.flushdb();
    const one = await arranged(owner.token, 'Study');
    const two = await arranged(owner.token, 'Study again');
    // An idea whose picture was erased may not be shown; the name kept on the board still says which.
    const gone = async (b: typeof one) => {
      await h.db
        .sql`UPDATE board_items SET kind = 'idea', note_text = NULL, swatch = NULL, label_text = NULL, snapshot = '{"title":"Blue lamp"}'::jsonb WHERE id = ${b.items[0]!.id}`;
      return { board_id: b.board.id };
    };
    const old = (
      await as(owner.token)
        .post('/canvas/documents/from-board', await gone(one))
        .expect(200)
    ).body as MoodboardFromBoardResult;
    expect(Object.keys(old.skipped[0]!)).toEqual(['placement_id', 'reason']);
    const made = MoodboardFromBoardResult.parse(
      (
        await as(owner.token)
          .newer('/canvas/documents/from-board', await gone(two))
          .expect(200)
      ).body,
    );
    expect(made.skipped[0]).toMatchObject({ reason: 'unavailable', title: 'Blue lamp' });

    await h.db
      .sql`UPDATE canvas_elements SET props = props || '{"made_with_ai": true}' WHERE document_id = ${made.document_id} AND type = 'swatch'`;
    const look = (body: unknown) =>
      MoodboardList.parse(body).previews!.find((p) => p.document_id === made.document_id)!;
    const list = '/canvas/documents?include=boards';
    expect(look((await as(owner.token).newer(list).expect(200)).body).tatva_ai).toBe(true);
    expect(look((await as(owner.token).get(list).expect(200)).body)).not.toHaveProperty('tatva_ai');
  });

  it('adds stubs for boards that are not moodboards yet; the plain list is unchanged', async () => {
    // Many boards were made above; start this one with fresh write allowances.
    await h.valkey.flushdb();
    const { board: fresh } = await arranged(owner.token, 'Pooja room');
    const plain = (await as(owner.token).get('/canvas/documents').expect(200)).body;
    expect(Object.keys(plain)).toEqual(['data']);
    CanvasDocumentList.parse(plain);
    const merged = MoodboardList.parse(
      (await as(owner.token).get('/canvas/documents?include=boards').expect(200)).body,
    );
    expect(merged.data).toEqual(plain.data);
    const stub = merged.board_stubs!.find((s) => s.board_id === fresh.id)!;
    expect(stub).toMatchObject({ kind: 'board_stub', title: 'Pooja room', item_count: 6 });
    // A converted board is no longer a stub; the stranger sees none of the owner's boards.
    const r = MoodboardFromBoardResult.parse(
      (
        await as(owner.token)
          .post('/canvas/documents/from-board', { board_id: fresh.id })
          .expect(200)
      ).body,
    );
    const after = MoodboardList.parse(
      (await as(owner.token).get('/canvas/documents?include=boards').expect(200)).body,
    );
    expect(after.board_stubs!.some((s) => s.board_id === fresh.id)).toBe(false);
    expect(after.data.some((d) => d.id === r.document_id)).toBe(true);
    // The card preview: the converted board's swatches, no pictures (notes and swatches only).
    expect(after.previews!.find((p) => p.document_id === r.document_id)).toEqual({
      document_id: r.document_id,
      file_ids: [],
      swatches: ['#eae4d8', '#7d5d2e', '#6f7358'],
    });
    const theirs = MoodboardList.parse(
      (await as(stranger.token).get('/canvas/documents?include=boards').expect(200)).body,
    );
    expect(theirs.board_stubs).toEqual([]);
    await as(owner.token).get('/canvas/documents?include=everything').expect(400);
  });
});
