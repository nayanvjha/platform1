import { randomUUID } from 'node:crypto';
import {
  CanvasDocument,
  CanvasDocumentFull,
  CanvasFocus,
  CanvasOpResult,
  CanvasPasteResult,
  ErrorEnvelope,
  HomeProjectDetail,
  SpineProjectList,
} from '@tatva/contracts';
import { LIBRARY_HOLDER_USER_ID } from '@tatva/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * SMC-04 (F-48, F-62) on the real AppModule: items copied from one canvas into another. Each picture
 * is checked again by the server, keeps its credit and its Tatva AI mark whatever the client sends,
 * and is left out and named when the member may not use it there. Also the suggested crop's focus.
 */
let h: Harness;
let owner: { token: string; userId: string };
let friend: { token: string; userId: string };
let stranger: { token: string; userId: string };
let project: string;
let other: string;
let from: string;
let to: string;
let friendDoc: string;
let licensed: { item: string; file: string; asset: string };
const PREFIX = '97550';
const CREDIT = 'Photo: Studio Rao';
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const as = (t: string) => ({
  get: (p: string) => request(server()).get(`/api/v1${p}`).set(bearer(t)),
  post: (p: string, b: object = {}, key?: string) => {
    const r = request(server()).post(`/api/v1${p}`).set(bearer(t));
    return (key ? r.set('Idempotency-Key', key) : r).send(b);
  },
});

async function file(ownerId: string, purpose = 'canvas_asset'): Promise<string> {
  const id = randomUUID();
  const library = purpose === 'library_asset';
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind, rights, variants)
    VALUES (${id}, ${ownerId}, ${purpose}::file_purpose, 'private', ${`files/${id}/x.jpg`}, 'image/jpeg', 10, 1200, 900,
            ${randomUUID().replaceAll('-', '').repeat(2)}, 'clean', 'approved', true, now(),
            ${library ? 'tatva_owned' : purpose === 'ai_output' ? 'ai_output' : 'user_upload'},
            ${library ? '{"licence_id":"tatva-assignment"}' : null}::jsonb,
            ${JSON.stringify({ display: `files/${id}/display.jpg` })}::jsonb)`;
  return id;
}

type El = Record<string, unknown> & { id: string; props: Record<string, unknown> };
const item = (o: Partial<El> = {}): El => ({
  id: randomUUID(),
  type: 'image',
  parent_id: null,
  z: 1,
  x: 10,
  y: 20,
  w: 300,
  h: 200,
  rotation: 0,
  locked: false,
  ...o,
  props: o.props ?? {},
});
/** Puts an element on a canvas as stored, past the rules a client meets. */
async function stored(doc: string, e: El) {
  await h.db.sql`
    INSERT INTO canvas_elements (id, document_id, type, z, x, y, w, h, rotation, props, file_id, locked, field_versions, created_by)
    VALUES (${e.id}, ${doc}, ${e.type as string}, 1, 0, 0, 300, 200, 0, ${JSON.stringify(e.props)}::jsonb,
            ${(e.props.file_id as string | undefined) ?? null}, false, '{}'::jsonb, ${owner.userId})`;
}
const paste = async (elements: El[], doc = to, token = owner.token, source = from) =>
  CanvasPasteResult.parse(
    (
      await as(token)
        .post(`/canvas/documents/${doc}/paste`, { from_document_id: source, elements })
        .expect(200)
    ).body,
  );
const newDoc = async (token: string, projectId: string) =>
  CanvasDocument.parse(
    (
      await as(token)
        .post('/canvas/documents', { title: 'Board', home_project_id: projectId }, randomUUID())
        .expect(201)
    ).body,
  ).id;
const newProject = async (token: string, name: string) =>
  HomeProjectDetail.parse((await as(token).post('/home-projects', { name }).expect(201)).body).id;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  const make = memberFactory(h, PREFIX);
  owner = await make('Asha Rao', 'homeowner');
  friend = await make('Kabir Das', 'homeowner');
  await h.valkey.flushdb();
  stranger = await make('Neha Jain', 'homeowner');
  for (const f of [
    'plan_studio',
    'project_spine',
    'canvas_web',
    'canvas_interior_tools',
    'smc_canvas_edit',
  ])
    await setFlag(`features.${f}`, true);
  project = await newProject(owner.token, 'Our flat');
  other = await newProject(owner.token, 'Parents’ flat');
  const friendProject = await newProject(friend.token, 'My flat');
  from = await newDoc(owner.token, project);
  to = await newDoc(owner.token, other);
  friendDoc = await newDoc(friend.token, friendProject);
  // The friend may look at the first project, and so at its canvas.
  await as(owner.token)
    .post(`/home-projects/${project}/members`, { phone: `${PREFIX}00001`, role: 'viewer' })
    .expect(201);
  const invited = SpineProjectList.parse(
    (await as(friend.token).get('/me/projects').expect(200)).body,
  );
  await as(friend.token)
    .post(`/me/project-invites/${invited.data.find((p) => p.id === project)!.invite_id}/accept`)
    .expect(200);

  // A licensed picture in a live collection.
  const [src] = await h.db.sql<{ id: string }[]>`
    INSERT INTO content_sources (channel, name) VALUES ('tatva_editorial', 'TEST paste') RETURNING id`;
  const [lic] = await h.db.sql<{ id: string }[]>`
    INSERT INTO content_licences (source_id, licence_type, rights_holder, allowed_display, allowed_commercial,
                                  allowed_edit, attribution_required, attribution_text, starts_at, review_due_at)
    VALUES (${src!.id}, 'tatva-assignment', 'Studio Rao', true, true, false, true, ${CREDIT},
            now() - interval '1 day', now() + interval '180 days') RETURNING id`;
  const lf = await file(LIBRARY_HOLDER_USER_ID, 'library_asset');
  const [design] = await h.db.sql<{ id: string }[]>`
    INSERT INTO studio_designs (source_kind, file_id, category_id, title, attribution, status, published_at)
    VALUES ('licensed', ${lf}, (SELECT id FROM studio_categories WHERE slug = 'modular-kitchens'), 'Sage kitchen',
            '{"label":"tatva_editorial"}'::jsonb, 'published', now()) RETURNING id`;
  const [asset] = await h.db.sql<{ id: string }[]>`
    INSERT INTO library_assets (status, source_id, licence_id, file_id, title, category_id, checklist, studio_design_id, published_at)
    VALUES ('published', ${src!.id}, ${lic!.id}, ${lf}, 'Sage kitchen',
            (SELECT id FROM studio_categories WHERE slug = 'modular-kitchens'), '{}'::jsonb, ${design!.id}, now()) RETURNING id`;
  const [staff] = await h.db.sql<{ id: string }[]>`
    INSERT INTO staff (email, name, role) VALUES ('paste@example.test', 'Curator', 'ops') RETURNING id`;
  const [col] = await h.db.sql<{ id: string }[]>`
    INSERT INTO collections (slug, title, status, published_at, created_by_staff_id)
    VALUES ('test-paste', 'TEST paste', 'live', now(), ${staff!.id}) RETURNING id`;
  const [ci] = await h.db.sql<{ id: string }[]>`
    INSERT INTO collection_items (collection_id, library_asset_id, position, added_by_staff_id)
    VALUES (${col!.id}, ${asset!.id}, 0, ${staff!.id}) RETURNING id`;
  licensed = { item: ci!.id, file: lf, asset: asset!.id };
});
afterAll(async () => {
  await h?.close();
});

describe('POST /canvas/documents/:id/paste', () => {
  it('a licensed picture keeps its credit and source, and what the member did to it', async () => {
    const placed = CanvasOpResult.parse(
      (
        await as(owner.token)
          .post(`/canvas/documents/${from}/import`, {
            source: 'collection_item',
            item_id: licensed.item,
            x: 0,
            y: 0,
          })
          .expect(201)
      ).body,
    ).elements[0]!;
    const crop = { t: 0.1, r: 0.2, b: 0, l: 0 };
    const copy = item({ props: { ...placed.props, crop, flip_x: true, opacity: 0.5 } });

    // The plain op, which is all there was before, refuses the same copy.
    await as(owner.token)
      .post(`/canvas/documents/${to}/ops`, {
        base_version: 1,
        ops: [{ op: 'create', element: copy }],
      })
      .expect(404);

    const r = await paste([copy]);
    expect(r).toMatchObject({ ops_applied: 1, refused: [] });
    expect(r.elements[0]).toMatchObject({
      id: copy.id,
      x: 10,
      file_id: licensed.file,
      props: {
        credit: CREDIT,
        credit_locked: true,
        source: { kind: 'collection_item', id: licensed.item },
        crop,
        flip_x: true,
        opacity: 0.5,
      },
    });
    // Like an import, it is listed in the other project's assets.
    const assets = await h.db.sql`
      SELECT 1 FROM project_assets WHERE project_id = ${other} AND library_asset_id = ${licensed.asset}`;
    expect(assets).toHaveLength(1);
    // What was pasted is what a reload reads.
    const read = CanvasDocumentFull.parse(
      (await as(owner.token).get(`/canvas/documents/${to}`).expect(200)).body,
    );
    expect(read.elements.find((e) => e.id === copy.id)!.props).toEqual(r.elements[0]!.props);
  });

  it('a client that drops or changes the credit, the source or the mark does not get its way', async () => {
    const stripped = item({ props: { file_id: licensed.file, status: 'ready' } });
    const renamed = item({
      props: {
        file_id: licensed.file,
        credit: 'Mine',
        source: { kind: 'upload', id: licensed.file },
      },
    });
    const made = await file(owner.userId, 'ai_output');
    await stored(from, item({ props: { file_id: made, made_with_ai: true } }));
    const unmarked = item({ props: { file_id: made, made_with_ai: false } });
    const r = await paste([stripped, renamed, unmarked]);
    expect(r.refused).toEqual([]);
    const props = (id: string) => r.elements.find((e) => e.id === id)!.props;
    for (const e of [stripped, renamed])
      expect(props(e.id)).toMatchObject({
        credit: CREDIT,
        credit_locked: true,
        source: { kind: 'collection_item', id: licensed.item },
      });
    expect(props(unmarked.id).made_with_ai).toBe(true);
  });

  it('a private upload goes with its owner and with nobody else', async () => {
    const photo = await file(owner.userId);
    await stored(from, item({ props: { file_id: photo, credit: 'Our hall' } }));
    const copy = () => item({ props: { file_id: photo, credit: 'Our hall' } });
    expect((await paste([copy()])).elements[0]).toMatchObject({
      file_id: photo,
      props: { credit: 'Our hall' },
    });
    // The friend sees it on the shared canvas, and cannot carry it to their own.
    const theirs = copy();
    const note = item({ type: 'sticky', props: { text: 'Ask about the sofa' } });
    const r = await paste([theirs, note], friendDoc, friend.token);
    expect(r.refused).toEqual([{ element_id: theirs.id, reason: 'file_not_available' }]);
    expect(r.elements.map((e) => e.id)).toEqual([note.id]);
    expect(r.ops_applied).toBe(1);
    // The licensed picture is for everyone, with its credit.
    const shown = await paste(
      [item({ props: { file_id: licensed.file } })],
      friendDoc,
      friend.token,
    );
    expect(shown.elements[0]!.props.credit).toBe(CREDIT);
  });

  it('a picture whose licence ended and a product no longer listed are left out', async () => {
    const [m] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_makers (slug, name) VALUES ('test-paste-maker', 'TEST maker') RETURNING id`;
    const [p] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_products (maker_id, slug, name, category)
      VALUES (${m!.id}, 'paste-sofa', 'TEST Sofa', 'sofa') RETURNING id`;
    const card = () =>
      item({
        type: 'product',
        props: { product_id: p!.id, name: 'Renamed by the client', match: 'exact' },
      });
    const listed = await paste([card()]);
    expect(listed.elements[0]!.props).toMatchObject({
      name: 'TEST Sofa',
      maker: 'TEST maker',
      match: 'exact',
    });

    await h.db.sql`UPDATE catalogue_products SET status = 'retired' WHERE id = ${p!.id}`;
    await h.db.sql`UPDATE library_assets SET status = 'expired' WHERE id = ${licensed.asset}`;
    const picture = item({ props: { file_id: licensed.file } });
    const gone = card();
    const before = await version(to);
    const r = await paste([picture, gone]);
    expect(r).toEqual({
      version: before,
      elements: [],
      ops_applied: 0,
      refused: [
        { element_id: picture.id, reason: 'licence_withdrawn' },
        { element_id: gone.id, reason: 'licence_withdrawn' },
      ],
    });
    expect(await version(to)).toBe(before);
    await h.db.sql`UPDATE library_assets SET status = 'published' WHERE id = ${licensed.asset}`;
  });

  it('a Tatva AI room picture stays on its canvas; a note in the same frame keeps its place', async () => {
    const made = await file(owner.userId, 'ai_output');
    const generated = {
      ai_run_output_id: randomUUID(),
      run_id: randomUUID(),
      brief_run_id: randomUUID(),
      brief_version: 1,
      element_ids: [],
      copied_reference: false,
    };
    await stored(from, item({ props: { file_id: made, made_with_ai: true, generated } }));
    const frame = item({ type: 'frame', x: 100, y: 200, props: { name: 'Concept', generated } });
    // Without its marker, as a changed client might send it.
    const picture = item({ parent_id: frame.id, props: { file_id: made } });
    const note = item({ type: 'sticky', parent_id: frame.id, props: { text: 'Warmer' } });
    // Children first: the server puts parents before them.
    const r = await paste([note, picture, frame]);
    expect(r.refused.map((x) => [x.element_id, x.reason]).sort()).toEqual(
      [
        [frame.id, 'generated_not_allowed'],
        [picture.id, 'generated_not_allowed'],
      ].sort(),
    );
    expect(r.elements).toHaveLength(1);
    expect(r.elements[0]).toMatchObject({ id: note.id, parent_id: null, x: 110, y: 220 });
  });

  it('groups keep their shape, and a group left empty is not pasted', async () => {
    const group = item({ type: 'group', x: 5, y: 5 });
    const shape = item({
      type: 'shape',
      parent_id: group.id,
      props: { shape: 'rectangle', opacity: 0.3 },
    });
    const r = await paste([shape, group]);
    expect(r.elements.find((e) => e.id === shape.id)!.parent_id).toBe(group.id);
    const empty = item({ type: 'group' });
    const bad = item({ parent_id: empty.id, props: { file_id: randomUUID() } });
    const none = await paste([empty, bad]);
    expect(none.elements).toEqual([]);
    expect(none.refused).toEqual([{ element_id: bad.id, reason: 'file_not_available' }]);
  });

  it('needs to see the first canvas and edit the second; a bad batch changes nothing', async () => {
    const note = () => item({ type: 'sticky', props: { text: 'Hello' } });
    const send = (token: string, doc: string, source: string, elements = [note()]) =>
      as(token).post(`/canvas/documents/${doc}/paste`, { from_document_id: source, elements });
    await send(stranger.token, to, from).expect(404);
    await send(friend.token, from, friendDoc).expect(404); // only a viewer there
    await send(friend.token, friendDoc, to).expect(404); // cannot see the source
    await send(owner.token, to, randomUUID()).expect(404);
    const a = note();
    const before = await version(to);
    await send(owner.token, to, from, [a, a]).expect(400);
    const x = randomUUID();
    const y = randomUUID();
    await send(owner.token, to, from, [
      item({ id: x, type: 'group', parent_id: y }),
      item({ id: y, type: 'group', parent_id: x }),
    ]).expect(400);
    expect(await version(to)).toBe(before);
  });
});

describe('GET /canvas/documents/:id/files/:fileId/focus', () => {
  it('gives the box of a picture on the canvas to who may see it, and null before it is known', async () => {
    const photo = await file(owner.userId);
    await stored(from, item({ props: { file_id: photo } }));
    const path = `/canvas/documents/${from}/files/${photo}/focus`;
    const read = async () =>
      CanvasFocus.parse((await as(friend.token).get(path).expect(200)).body).focus_box;
    expect(await read()).toBeNull();
    const box = { x: 0.1, y: 0.2, w: 0.5, h: 0.6 };
    await h.db.sql`
      INSERT INTO file_features (file_id, focus_box)
      VALUES (${photo}, ${JSON.stringify({ ...box, method: 'attention', version: 1 })}::jsonb)`;
    expect(await read()).toEqual(box);
    await as(stranger.token).get(path).expect(404);
    await as(owner.token)
      .get(`/canvas/documents/${from}/files/${await file(owner.userId)}/focus`)
      .expect(404);
  });
});

describe('off', () => {
  it('both routes answer 404 for the owner, and stored crops are still read and kept', async () => {
    const photo = await file(owner.userId);
    const crop = { t: 0, r: 0.5, b: 0, l: 0 };
    const e = item({ props: { file_id: photo, crop, flip_y: true, opacity: 0.4 } });
    await stored(from, e);
    await setFlag('features.smc_canvas_edit', false);
    const body = { from_document_id: from, elements: [item({ props: { file_id: photo } })] };
    expect(
      codeOf((await as(owner.token).post(`/canvas/documents/${to}/paste`, body).expect(404)).body),
    ).toBe('FEATURE_OFF');
    await as(owner.token).get(`/canvas/documents/${from}/files/${photo}/focus`).expect(404);
    // An older client moves the item and gives it words: the rest of its props stay.
    const r = CanvasOpResult.parse(
      (
        await as(owner.token)
          .post(`/canvas/documents/${from}/ops`, {
            base_version: await version(from),
            ops: [{ op: 'update', id: e.id, fields: { x: 5, props: { ...e.props, alt: 'Hall' } } }],
          })
          .expect(200)
      ).body,
    );
    expect(r.elements[0]!.props).toEqual({ ...e.props, alt: 'Hall' });
    await setFlag('features.smc_canvas_edit', true);
  });

  it('a crop, flip or opacity of the wrong shape is refused', async () => {
    for (const bad of [{ crop: { t: 0.1 } }, { crop: 'half' }, { flip_x: 1 }, { opacity: 1.5 }])
      await as(owner.token)
        .post(`/canvas/documents/${from}/ops`, {
          base_version: await version(from),
          ops: [
            {
              op: 'create',
              element: item({ props: { file_id: await file(owner.userId), ...bad } }),
            },
          ],
        })
        .expect(400);
  });
});

async function version(id: string): Promise<number> {
  const [r] = await h.db.sql<
    { version: number }[]
  >`SELECT version FROM canvas_documents WHERE id = ${id}`;
  return r!.version;
}
