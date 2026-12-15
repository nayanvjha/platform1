import { randomUUID } from 'node:crypto';
import {
  BoardCheckResult,
  CanvasDocument,
  ErrorEnvelope,
  HomeProjectDetail,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * SMC-09: Check this board on the real AppModule. The switch, who may ask, the findings each fact in
 * the database leads to, the room it uses, and that a check changes nothing.
 */
let h: Harness;
let owner: { token: string; userId: string };
let stranger: { token: string; userId: string };
let projectId: string;
let doc: string;
const PREFIX = '97549';
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const post = (token: string, path: string, body: object = {}, key?: string) => {
  const r = request(server()).post(`/api/v1${path}`).set(bearer(token));
  return (key ? r.set('Idempotency-Key', key) : r).send(body);
};
const check = async (body: object = {}) =>
  BoardCheckResult.parse(
    (await post(owner.token, `/canvas/documents/${doc}/check`, body).expect(200)).body,
  );

async function file(
  o: { phash?: string; source_kind?: string; colour?: string } = {},
): Promise<string> {
  const id = randomUUID();
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width,
      height, sha256, scan_status, moderation_status, exif_stripped, upload_completed_at, variants,
      phash, source_kind)
    VALUES (${id}, ${owner.userId}, 'canvas_asset', 'private', ${`files/${id}/x.jpg`}, 'image/jpeg',
      10, 1200, 900, ${'b'.repeat(64)}, 'clean', 'pending', true, now(),
      ${JSON.stringify({ display: `files/${id}/display.jpg` })}::jsonb,
      ${o.phash ?? null}::bigint, ${o.source_kind ?? 'user_upload'})`;
  if (o.colour)
    await h.db.sql`
      INSERT INTO file_features (file_id, dominant_colours)
      VALUES (${id}, ${JSON.stringify([{ hex: o.colour, weight: 1, role: 'dominant' }])}::jsonb)`;
  return id;
}

async function place(type: string, props: Record<string, unknown>, fileId: string | null = null) {
  const id = randomUUID();
  await h.db.sql`
    INSERT INTO canvas_elements (id, document_id, type, z, x, y, w, h, rotation, props, file_id,
      locked, field_versions, created_by)
    VALUES (${id}, ${doc}, ${type}, 1, 10, 20, 100, 100, 0, ${JSON.stringify(props)}::jsonb,
      ${fileId}, false, '{}'::jsonb, ${owner.userId})`;
  return id;
}
const picture = (fileId: string, props: Record<string, unknown> = {}) =>
  place('image', { file_id: fileId, status: 'ready', ...props }, fileId);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  const make = memberFactory(h, PREFIX);
  owner = await make('Asha Rao', 'homeowner');
  stranger = await make('Neha Jain', 'homeowner');
  for (const f of ['plan_studio', 'project_spine', 'canvas_web', 'smc_board_check'])
    await setFlag(`features.${f}`, true);
  projectId = HomeProjectDetail.parse(
    (await post(owner.token, '/home-projects', { name: 'Our flat' }).expect(201)).body,
  ).id;
  doc = CanvasDocument.parse(
    (
      await post(
        owner.token,
        '/canvas/documents',
        { title: 'Living room', home_project_id: projectId },
        randomUUID(),
      ).expect(201)
    ).body,
  ).id;
});
afterAll(async () => {
  await h?.close();
});

describe('POST /canvas/documents/:id/check', () => {
  it('an empty board has no findings and names only the rules that ran', async () => {
    const r = await check();
    expect(r).toMatchObject({ findings: [], left_out: 0, room_type: null, palette: [] });
    expect(r.checked).toEqual(['duplicates', 'credits', 'tatva_ai_labels', 'catalogue']);
  });

  it('two copies of one file give one finding with both items', async () => {
    const f = await file();
    const ids = [await picture(f), await picture(f)].sort();
    const r = await check();
    expect(r.findings.filter((x) => x.kind === 'duplicate_image')).toEqual([
      {
        id: expect.any(String) as string,
        kind: 'duplicate_image',
        element_ids: ids,
        facts: { match: 'same_file', copies: 2 },
      },
    ]);
  });

  it('near pictures are compared by their stored hash, within the media setting', async () => {
    const a = await picture(await file({ phash: '-1' }));
    const b = await picture(await file({ phash: '-2' }));
    const near = (await check()).findings.filter((x) => x.facts.match === 'near');
    expect(near).toHaveLength(1);
    expect(near[0]).toMatchObject({ element_ids: [a, b].sort(), facts: { hamming: 1 } });
  });

  it('a picture far from the board’s swatches is named with its distance', async () => {
    for (const hex of ['#f0ead6', '#c9a87a', '#e5dcc5'])
      await place('swatch', { name: 'Swatch', hex });
    const odd = await picture(await file({ colour: '#1030d0' }));
    const r = await check();
    expect(r.palette_source).toBe('swatches');
    const off = r.findings.filter((x) => x.kind === 'off_palette');
    expect(off.map((x) => x.element_ids)).toEqual([[odd]]);
    expect(Number(off[0]!.facts.delta_e)).toBeGreaterThan(Number(off[0]!.facts.threshold));
  });

  it('essentials need a room: asked for, then from the board the canvas came from', async () => {
    const slots = (r: BoardCheckResult, kind: string) =>
      r.findings.filter((x) => x.kind === kind).map((x) => x.facts.slot);
    const asked = await check({ room_type: 'living' });
    expect(asked.room_type).toBe('living');
    expect(slots(asked, 'missing_essential')).toEqual(['seating', 'rug', 'storage']);
    expect(slots(asked, 'cannot_check_essential')).toEqual(['lighting']);

    const [b] = await h.db.sql<{ id: string }[]>`
      INSERT INTO boards (owner_user_id, name, room_type)
      VALUES (${owner.userId}, 'Study', 'study') RETURNING id`;
    // Only a board's own A4 canvas names its board (canvas_documents_board_ck).
    await h.db.sql`
      UPDATE canvas_documents SET kind = 'board_a4', source_board_id = ${b!.id} WHERE id = ${doc}`;
    expect((await check()).room_type).toBe('study');
    await post(owner.token, `/canvas/documents/${doc}/check`, { room_type: 'garage' }).expect(400);
  });

  it('staff can replace the essentials; a room they leave out has none', async () => {
    await h.db.sql`
      INSERT INTO settings (key, value, description) VALUES ('canvas.board_check_essentials',
        ${JSON.stringify({ study: [{ slot: 'desk', label: 'Desk', categories: ['desk'] }] })}::jsonb,
        'test')`;
    const r = await check();
    expect(
      r.findings.filter((x) => x.kind === 'missing_essential').map((x) => x.facts.slot),
    ).toEqual(['desk']);
    expect((await check({ room_type: 'living' })).checked).not.toContain('essentials');
    await h.db.sql`DELETE FROM settings WHERE key = 'canvas.board_check_essentials'`;
  });

  it('credit, label and catalogue findings come from the stored facts', async () => {
    const idea = await picture(await file(), {
      source: { kind: 'collection_item', id: randomUUID() },
    });
    const unlabelled = await picture(await file({ source_kind: 'ai_output' }));
    const labelled = await picture(await file({ source_kind: 'ai_output' }), {
      made_with_ai: true,
    });
    const gone = await place('product', { product_id: randomUUID(), name: 'Old chair' });
    const { findings } = await check();
    const ids = (kind: string) =>
      findings.filter((x) => x.kind === kind).flatMap((x) => x.element_ids);
    expect(ids('no_credit')).toEqual([idea]);
    expect(ids('tatva_ai_unlabelled')).toEqual([unlabelled]);
    expect(ids('tatva_ai_unlabelled')).not.toContain(labelled);
    expect(ids('product_unavailable')).toEqual([gone]);
  });

  it('a product members can see is counted; one they cannot is named', async () => {
    const [supplier] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_suppliers (slug, name, status, verified_at)
      VALUES ('test-check-supplier', 'TEST check supplier', 'active', now()) RETURNING id`;
    const [source] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_sources (kind, name, supplier_id)
      VALUES ('supplier_sheet', 'TEST board check', ${supplier!.id}) RETURNING id`;
    await h.db.sql`
      INSERT INTO catalogue_source_permissions (source_id, granted_by_name, granted_on, evidence_ref,
        allow_display, allow_download, allow_transform, allow_commercial)
      VALUES (${source!.id}, 'TEST owner', '2026-01-01', 'TEST letter', true, false, false, true)`;
    const [m] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_makers (slug, name) VALUES ('test-check-maker', 'TEST Check Maker')
      RETURNING id`;
    const [p] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_products (maker_id, slug, name, category, review_state, source_id)
      VALUES (${m!.id}, 'check-sofa', 'TEST Sofa', 'sofa', 'approved', ${source!.id})
      RETURNING id`;
    const before = await check();
    const card = await place('product', { product_id: p!.id, name: 'Listed' });
    const shown = await check({ room_type: 'living' });
    expect(shown.counted).toBe(before.counted + 1);
    expect(
      shown.findings.filter((x) => x.kind === 'missing_essential').map((x) => x.facts.slot),
    ).toEqual(['rug', 'storage']);
    const named = (r: BoardCheckResult) =>
      r.findings.filter((x) => x.kind === 'product_unavailable').flatMap((x) => x.element_ids);
    expect(named(shown)).not.toContain(card);
    await h.db.sql`UPDATE catalogue_products SET status = 'retired' WHERE id = ${p!.id}`;
    expect(named(await check())).toContain(card);
    await h.db.sql`UPDATE catalogue_products SET status = 'active' WHERE id = ${p!.id}`;
    expect(named(await check())).not.toContain(card);
    // The permission behind its source ends: the same rule every catalogue read uses.
    await h.db.sql`
      UPDATE catalogue_source_permissions SET revoked_at = now(), revoked_reason = 'TEST'
       WHERE source_id = ${source!.id}`;
    expect(named(await check())).toContain(card);
  });

  it('changes nothing: the document, its elements and its versions are the same after a check', async () => {
    const state = async () =>
      JSON.stringify(
        await h.db.sql`
          SELECT d.version, d.updated_at,
                 (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM canvas_elements e WHERE e.document_id = d.id) AS elements,
                 (SELECT count(*) FROM canvas_versions v WHERE v.document_id = d.id) AS versions
            FROM canvas_documents d WHERE d.id = ${doc}`,
      );
    const before = await state();
    expect((await check({ room_type: 'living' })).findings.length).toBeGreaterThan(0);
    expect(await state()).toBe(before);
  });

  it('a stranger and an unknown canvas get 404; off, the route is not there for its owner', async () => {
    const path = `/canvas/documents/${doc}/check`;
    expect(codeOf((await post(stranger.token, path).expect(404)).body)).toBe('NOT_FOUND');
    expect(
      codeOf((await post(owner.token, `/canvas/documents/${randomUUID()}/check`).expect(404)).body),
    ).toBe('NOT_FOUND');
    await setFlag('features.smc_board_check', false);
    expect(codeOf((await post(owner.token, path).expect(404)).body)).toBe('FEATURE_OFF');
    await setFlag('features.smc_board_check', true);
    // It needs the canvas itself.
    await setFlag('features.canvas_web', false);
    await post(owner.token, path).expect(404);
    await setFlag('features.canvas_web', true);
  });
});
