import { randomUUID } from 'node:crypto';
import {
  AdminCanvasTemplate,
  AdminCanvasTemplateFull,
  AdminCanvasTemplateList,
  CANVAS_ARTBOARD_PRESETS,
  CANVAS_SLOT_HINTS,
  CanvasDocument,
  CanvasDocumentFull,
  CanvasDocumentList,
  CanvasSlotFillResult,
  CanvasTemplateFull,
  CanvasTemplateList,
  ErrorEnvelope,
  HomeProjectDetail,
  type CanvasElement,
} from '@tatva/contracts';
import { scene } from '@tatva/core';
import { LIBRARY_HOLDER_USER_ID } from '@tatva/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RealtimeService } from '../src/modules/canvas-documents/realtime.service';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * SMC-02, server part, against the real database: staff copy a canvas of the named author account into
 * a template and publish it once every picture is licensed; a member gets an independent copy; a board
 * fills the empty places the same way every time; no member route ever returns a template as a canvas.
 */
let h: Harness;
let author: { token: string; userId: string };
let member: { token: string; userId: string };
let other: { token: string; userId: string };
let ops: string;
let support: string;
let authorProject: string;
let memberProject: string;
/** A licensed library picture, its place in a live collection, and its licence. */
let licensed: { file: string; item: string; asset: string; licence: string };
let draftDoc: string;
let template: string;

const PREFIX = '97544';
const ADMIN = '/api/v1/admin/canvas/templates';
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const rulesOf = (body: unknown) =>
  (ErrorEnvelope.parse(body).error.details as { issues: { rule: string }[] }).issues.map(
    (i) => i.rule,
  );
const put = (key: string, value: object) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify(value)}::jsonb WHERE key = ${key}`;
const setFlag = (key: string, enabled: boolean) => put(key, { enabled });
const as = (t: string) => ({
  get: (p: string) => request(server()).get(`/api/v1${p}`).set(bearer(t)),
  post: (p: string, b: object = {}, key?: string) => {
    const r = request(server()).post(`/api/v1${p}`).set(bearer(t));
    return (key ? r.set('Idempotency-Key', key) : r).send(b);
  },
});
const admin = (cookie: string) => {
  const send =
    (m: 'post' | 'patch') =>
    (p: string, b: object = {}) =>
      (m === 'post'
        ? request(server()).post(`${ADMIN}${p}`)
        : request(server()).patch(`${ADMIN}${p}`)
      )
        .set('Cookie', cookie)
        .set('Origin', ADMIN_ORIGIN)
        .set('X-Action-Reason', encodeURIComponent('First template set'))
        .send(b);
  return {
    get: (p = '') =>
      request(server()).get(`/api/v1/admin/canvas/templates${p}`).set('Cookie', cookie),
    post: send('post'),
    patch: send('patch'),
  };
};

async function picture(ownerId: string, purpose = 'canvas_asset'): Promise<string> {
  const f = randomUUID();
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind, rights, variants)
    VALUES (${f}, ${ownerId}, ${purpose}::file_purpose, 'private', ${`files/${f}/x.jpg`}, 'image/jpeg', 10, 1200, 900,
            ${'b'.repeat(64)}, 'clean', 'approved', true, now(),
            ${purpose === 'library_asset' ? 'tatva_owned' : 'user_upload'},
            ${purpose === 'library_asset' ? '{"licence_id":"tatva-assignment"}' : null}::jsonb,
            ${JSON.stringify({ display: `files/${f}/display.jpg`, thumb: `files/${f}/thumb.jpg` })}::jsonb)`;
  return f;
}

async function project(who: { token: string }, name: string): Promise<string> {
  return HomeProjectDetail.parse(
    (await as(who.token).post('/home-projects', { name }).expect(201)).body,
  ).id;
}

const el = (type: string, o: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  type,
  parent_id: null,
  z: 1,
  x: 0,
  y: 0,
  w: 100,
  h: 100,
  rotation: 0,
  props: {},
  locked: false,
  ...o,
});

/** A canvas with a 25 x 20 cm page: two picture places (the first holding `stand`), one swatch, one title. */
async function compose(
  who: { token: string },
  projectId: string,
  stand?: Record<string, unknown>,
): Promise<string> {
  const d = CanvasDocument.parse(
    (
      await as(who.token)
        .post(
          '/canvas/documents',
          { title: 'Draft board', home_project_id: projectId },
          randomUUID(),
        )
        .expect(201)
    ).body,
  );
  const page = scene.artboard('cm_25x20');
  const frame = el('frame', {
    ...scene.artboardBox(page),
    props: { name: 'Page', artboard: page },
  });
  const place = (order: number, kind_hint: string, o: object = {}) =>
    el('frame', {
      parent_id: frame.id,
      z: order,
      x: order * 220,
      w: 200,
      h: 100,
      props: { slot: { kind_hint, order, ...(order === 0 && stand ? { placeholder: true } : {}) } },
      ...o,
    });
  const first = place(0, 'image');
  const elements = [
    frame,
    first,
    place(1, 'image'),
    place(2, 'colour_swatch'),
    el('text', { parent_id: frame.id, z: 9, props: { text: 'Living room', font: 'display' } }),
    ...(stand ? [el('image', { parent_id: first.id, props: stand })] : []),
  ];
  await as(who.token)
    .post(`/canvas/documents/${d.id}/ops`, {
      base_version: d.version,
      ops: elements.map((element) => ({ op: 'create', element })),
    })
    .expect(200);
  return d.id;
}

const full = async (who: { token: string }, id: string) =>
  CanvasDocumentFull.parse((await as(who.token).get(`/canvas/documents/${id}`).expect(200)).body);
const about = {
  title: 'Japandi living',
  category: 'living',
  style_slugs: ['japandi'],
  room_types: ['living'],
};
const importDoc = async (document_id: string, over: object = {}) =>
  AdminCanvasTemplate.parse(
    (
      await admin(ops)
        .post('/import', { document_id, ...about, ...over })
        .expect(201)
    ).body,
  );
const listed = async (query = '') =>
  CanvasTemplateList.parse(
    (await as(member.token).get(`/canvas/templates${query}`).expect(200)).body,
  ).data;
const copy = async (id: string, body: object = {}) =>
  CanvasDocument.parse(
    (
      await as(member.token)
        .post(
          `/canvas/templates/${id}/apply`,
          { home_project_id: memberProject, ...body },
          randomUUID(),
        )
        .expect(201)
    ).body,
  );
const slots = (els: readonly CanvasElement[]) =>
  els
    .filter((e) => e.type === 'frame' && e.props.slot)
    .sort(
      (a, b) =>
        (a.props.slot as { order: number }).order - (b.props.slot as { order: number }).order,
    );

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  const make = memberFactory(h, PREFIX);
  author = await make('Template Author', 'homeowner');
  member = await make('Asha Rao', 'homeowner');
  other = await make('Neha Jain', 'homeowner');
  ops = await staffSession(h, 'ops-tpl@tatva.test', 'ops');
  support = await staffSession(h, 'support-tpl@tatva.test', 'support');
  for (const f of ['plan_studio', 'project_spine', 'canvas_web', 'canvas_interior_tools'])
    await setFlag(`features.${f}`, true);
  await setFlag('features.smc_templates', true);
  // Styles are seeded as drafts; staff have published this one.
  await h.db.sql`UPDATE styles SET status = 'active' WHERE slug IN ('japandi', 'industrial')`;
  authorProject = await project(author, 'Templates');
  memberProject = await project(member, 'Our flat');

  const file = await picture(LIBRARY_HOLDER_USER_ID, 'library_asset');
  const one = async (q: Promise<{ id: string }[]>) => (await q)[0]!.id;
  const src = await one(h.db.sql<{ id: string }[]>`
    INSERT INTO content_sources (channel, name) VALUES ('tatva_editorial', 'Tatva editorial SMC-02') RETURNING id`);
  const licence = await one(h.db.sql<{ id: string }[]>`
    INSERT INTO content_licences (source_id, licence_type, rights_holder, allowed_display, allowed_commercial,
                                  allowed_edit, attribution_required, attribution_text, starts_at, review_due_at)
    VALUES (${src}, 'tatva-assignment', 'Tatva Environment', true, true, true, true, 'Photo: Tatva Environment',
            now() - interval '1 day', now() + interval '180 days') RETURNING id`);
  const design = await one(h.db.sql<{ id: string }[]>`
    INSERT INTO studio_designs (source_kind, file_id, category_id, title, attribution, status, published_at)
    VALUES ('licensed', ${file}, (SELECT id FROM studio_categories WHERE slug = 'modular-kitchens'), 'Calm living',
            '{"label":"tatva_editorial"}'::jsonb, 'published', now()) RETURNING id`);
  const asset = await one(h.db.sql<{ id: string }[]>`
    INSERT INTO library_assets (status, source_id, licence_id, file_id, title, category_id, checklist, studio_design_id,
                                published_at)
    VALUES ('published', ${src}, ${licence}, ${file}, 'Calm living',
            (SELECT id FROM studio_categories WHERE slug = 'modular-kitchens'), '{}'::jsonb, ${design}, now())
    RETURNING id`);
  const collection = await one(h.db.sql<{ id: string }[]>`
    INSERT INTO collections (slug, title, kind, primary_node_id, status, published_at, created_by_staff_id)
    VALUES ('smc-02', 'Template pictures', 'taxonomy',
            (SELECT id FROM taxonomy_nodes WHERE kind = 'rooms' AND slug = 'kitchen' LIMIT 1), 'live', now(),
            (SELECT id FROM staff WHERE email = 'ops-tpl@tatva.test')) RETURNING id`);
  const item = await one(h.db.sql<{ id: string }[]>`
    INSERT INTO collection_items (collection_id, studio_design_id, position, added_by_staff_id)
    VALUES (${collection}, ${design}, 0, (SELECT id FROM staff WHERE email = 'ops-tpl@tatva.test')) RETURNING id`);
  licensed = { file, item, asset, licence };
});
afterAll(async () => {
  await h?.close();
});

describe('staff prepare a template', () => {
  it('names the same page sizes and places in the contract and in the rules', () => {
    expect(CANVAS_ARTBOARD_PRESETS).toEqual([...scene.ARTBOARD_PRESET_IDS, 'custom']);
    expect(CANVAS_SLOT_HINTS).toEqual(scene.SLOT_HINTS);
  });

  it('copies nothing until an author account is named, and then only that account’s canvases', async () => {
    // The licensed picture reaches the author's canvas through the import panel, as it would by hand.
    const scratch = await compose(author, authorProject);
    const placed = (
      (
        await as(author.token)
          .post(`/canvas/documents/${scratch}/import`, {
            source: 'collection_item',
            item_id: licensed.item,
            x: 0,
            y: 0,
          })
          .expect(201)
      ).body as { elements: CanvasElement[] }
    ).elements[0]!;
    expect(placed.props).toMatchObject({ file_id: licensed.file, credit_locked: true });
    draftDoc = await compose(author, authorProject);
    const before = await full(author, draftDoc);
    const first = slots(before.elements)[0]!;
    await as(author.token)
      .post(`/canvas/documents/${draftDoc}/import`, {
        source: 'collection_item',
        item_id: licensed.item,
        x: 0,
        y: 0,
        parent_id: first.id,
      })
      .expect(201);
    const now = await full(author, draftDoc);
    await as(author.token)
      .post(`/canvas/documents/${draftDoc}/ops`, {
        base_version: now.document.version,
        ops: [
          {
            op: 'update',
            id: first.id,
            fields: { props: { slot: { kind_hint: 'image', order: 0, placeholder: true } } },
          },
        ],
      })
      .expect(200);

    const body = { document_id: draftDoc, ...about };
    const unset = await admin(ops).post('/import', body).expect(400);
    expect(rulesOf(unset.body)).toEqual(['template_author_not_set']);
    await put('canvas.template_author', { user_id: author.userId });
    // Staff can never copy a member's own canvas, whatever id they paste.
    const privateDoc = await compose(member, memberProject);
    await admin(ops)
      .post('/import', { ...body, document_id: privateDoc })
      .expect(404);
    const wrong = await admin(ops)
      .post('/import', { ...body, style_slugs: ['japandee'] })
      .expect(400);
    expect(rulesOf(wrong.body)).toEqual(['unknown_style']);

    const made = await importDoc(draftDoc);
    expect(made).toMatchObject({
      title: 'Japandi living',
      category: 'living',
      status: 'draft',
      problems: [],
      slot_count: 3,
      page: { preset: 'cm_25x20', width_mm: 250, height_mm: 200 },
    });
    template = made.id;
  });

  it('is for staff: a member 401, Support reads but does not write', async () => {
    await request(server())
      .get('/api/v1/admin/canvas/templates')
      .set(bearer(member.token))
      .expect(401);
    expect(
      AdminCanvasTemplateList.parse((await admin(support).get().expect(200)).body).data.map(
        (t) => t.id,
      ),
      // MB-02 seed 272 adds starter drafts beside the one made here.
    ).toContain(template);
    for (const path of ['/import', `/${template}/publish`, `/${template}/unpublish`])
      expect(codeOf((await admin(support).post(path).expect(403)).body)).toBe(
        'STAFF_ROLE_REQUIRED',
      );
    expect(codeOf((await admin(support).patch(`/${template}`).expect(403)).body)).toBe(
      'STAFF_ROLE_REQUIRED',
    );
  });

  it('refuses to publish without a page or a place, with a product, or with an unlicensed picture', async () => {
    const own = await picture(author.userId);
    const mine = await compose(author, authorProject, { file_id: own });
    const a = await importDoc(mine);
    expect(a.problems).toEqual(['picture_without_licence']);
    expect(rulesOf((await admin(ops).post(`/${a.id}/publish`).expect(400)).body)).toEqual([
      'picture_without_licence',
    ]);
    // Naming a licensed item on a picture that is not that item's does not help.
    const claimed = await compose(author, authorProject, {
      file_id: own,
      source: { kind: 'collection_item', id: licensed.item },
    });
    expect((await importDoc(claimed)).problems).toEqual(['picture_without_licence']);

    const bare = CanvasDocument.parse(
      (
        await as(author.token)
          .post(
            '/canvas/documents',
            { title: 'Bare', home_project_id: authorProject },
            randomUUID(),
          )
          .expect(201)
      ).body,
    );
    await as(author.token)
      .post(`/canvas/documents/${bare.id}/ops`, {
        base_version: 1,
        ops: [{ op: 'create', element: el('product', { props: { name: 'Sofa' } }) }],
      })
      .expect(200);
    expect((await importDoc(bare.id)).problems).toEqual([
      'no_page',
      'no_slot',
      'element_not_allowed',
    ]);
  });

  it('publishes, changes and takes down, with an audit row each time', async () => {
    expect(await listed()).toEqual([]);
    const on = AdminCanvasTemplate.parse(
      (await admin(ops).post(`/${template}/publish`).expect(200)).body,
    );
    expect(on.status).toBe('published');
    expect(on.published_at).not.toBeNull();
    expect((await listed()).map((t) => t.id)).toEqual([template]);
    await admin(ops).post(`/${template}/unpublish`).expect(200);
    expect(await listed()).toEqual([]);
    const renamed = AdminCanvasTemplate.parse(
      (await admin(ops).patch(`/${template}`, { title: 'Calm living' }).expect(200)).body,
    );
    expect(renamed).toMatchObject({
      title: 'Calm living',
      category: 'living',
      room_types: ['living'],
    });
    expect(renamed.styles.map((s) => s.slug)).toEqual(['japandi']);
    await admin(ops).post(`/${template}/publish`).expect(200);
    const rows = await h.db.sql<{ action: string; reason: string }[]>`
      SELECT action, reason FROM audit_log WHERE entity_id = ${template} ORDER BY id`;
    expect(rows.map((r) => r.action)).toEqual([
      'canvas.template.import',
      'canvas.template.publish',
      'canvas.template.unpublish',
      'canvas.template.update',
      'canvas.template.publish',
    ]);
    expect(new Set(rows.map((r) => r.reason))).toEqual(new Set(['First template set']));
  });
});

describe('a member copies a template', () => {
  it('lists by category, style and room, and shows what one is made of', async () => {
    expect((await listed('?category=living&style=japandi&room=living')).length).toBe(1);
    for (const q of ['?category=kitchen', '?style=industrial', '?room=kitchen'])
      expect(await listed(q)).toEqual([]);
    const t = CanvasTemplateFull.parse(
      (await as(member.token).get(`/canvas/templates/${template}`).expect(200)).body,
    );
    expect(t.elements).toHaveLength(6);
    await as(member.token)
      .get(`/canvas/templates/${template}/files/${licensed.file}?variant=display`)
      .expect(302);
    // A picture that is not in the template is not served through it.
    await as(member.token)
      .get(`/canvas/templates/${template}/files/${await picture(member.userId)}?variant=display`)
      .expect(404);
  });

  it('gets elements of their own, credits kept, and later template edits do not reach them', async () => {
    const key = randomUUID();
    const body = { home_project_id: memberProject };
    const made = CanvasDocument.parse(
      (await as(member.token).post(`/canvas/templates/${template}/apply`, body, key).expect(201))
        .body,
    );
    expect(made).toMatchObject({ title: 'Calm living', kind: 'infinite', role: 'owner' });
    const again = await as(member.token)
      .post(`/canvas/templates/${template}/apply`, body, key)
      .expect(201);
    expect((again.body as { id: string }).id).toBe(made.id);

    const source = AdminCanvasTemplateFull.parse(
      (await admin(ops).get(`/${template}`).expect(200)).body,
    );
    const mine = await full(member, made.id);
    expect(mine.elements).toHaveLength(source.elements.length);
    const theirs = new Set(source.elements.map((e) => e.id));
    expect(mine.elements.some((e) => theirs.has(e.id) || theirs.has(e.parent_id ?? ''))).toBe(
      false,
    );
    expect(JSON.stringify(mine)).not.toContain(template);
    expect(mine.elements.find((e) => e.type === 'image')!.props).toMatchObject({
      file_id: licensed.file,
      credit: 'Photo: Tatva Environment',
      credit_locked: true,
    });
    const [asset] = await h.db.sql`
      SELECT 1 FROM project_assets WHERE project_id = ${memberProject} AND canvas_document_id = ${made.id}`;
    expect(asset).toBeDefined();

    await h.db.sql`
      UPDATE canvas_elements SET props = '{"text":"Changed by staff"}'::jsonb
       WHERE document_id = ${template} AND type = 'text'`;
    expect(await full(member, made.id)).toEqual(mine);
    // The copy is the member's to change.
    const text = mine.elements.find((e) => e.type === 'text')!;
    await as(member.token)
      .post(`/canvas/documents/${made.id}/ops`, {
        base_version: mine.document.version,
        ops: [{ op: 'update', id: text.id, fields: { props: { text: 'Our living room' } } }],
      })
      .expect(200);
  });

  it('cannot copy a draft, or into a project that is not theirs', async () => {
    const draft = AdminCanvasTemplateList.parse(
      (await admin(ops).get().expect(200)).body,
    ).data.find((t) => t.status === 'draft')!;
    await as(member.token).get(`/canvas/templates/${draft.id}`).expect(404);
    await as(member.token)
      .post(`/canvas/templates/${draft.id}/apply`, { home_project_id: memberProject }, randomUUID())
      .expect(404);
    await as(other.token)
      .post(`/canvas/templates/${template}/apply`, { home_project_id: memberProject }, randomUUID())
      .expect(404);
  });

  it('loses the template, and not their copy, the moment its licence ends', async () => {
    const mine = await copy(template);
    const until = (at: string | null) => h.db.sql`
      UPDATE library_assets SET expires_at = ${at} WHERE id = ${licensed.asset}`;
    await until('2026-01-01T00:00:00Z');
    expect(await listed()).toEqual([]);
    await as(member.token).get(`/canvas/templates/${template}`).expect(404);
    await as(member.token)
      .post(`/canvas/templates/${template}/apply`, { home_project_id: memberProject }, randomUUID())
      .expect(404);
    expect((await full(member, mine.id)).elements).toHaveLength(6);
    await until(null);
    expect(await listed()).toHaveLength(1);
    // A collection taken down, or a design hidden, does the same.
    await h.db.sql`UPDATE collections SET status = 'draft' WHERE slug = 'smc-02'`;
    expect(await listed()).toEqual([]);
    await h.db.sql`UPDATE collections SET status = 'live' WHERE slug = 'smc-02'`;
    await h.db.sql`UPDATE studio_designs SET status = 'hidden' WHERE file_id = ${licensed.file}`;
    expect(await listed()).toEqual([]);
    await h.db.sql`UPDATE studio_designs SET status = 'published' WHERE file_id = ${licensed.file}`;
    expect(await listed()).toHaveLength(1);
  });
});

describe('a template is never a canvas', () => {
  it('is in no list and behind no document route, even for the author or with the id in hand', async () => {
    for (const who of [author, member]) {
      const list = CanvasDocumentList.parse(
        (await as(who.token).get('/canvas/documents').expect(200)).body,
      );
      expect(list.data.map((d) => d.id)).not.toContain(template);
      const p = `/canvas/documents/${template}`;
      for (const path of ['', '/import-candidates?tab=uploads', '/versions', '/people'])
        await as(who.token).get(`${p}${path}`).expect(404);
      await as(who.token)
        .post(`${p}/ops`, { base_version: 1, ops: [{ op: 'create', element: el('shape') }] })
        .expect(404);
    }
  });

  it('is refused by every reader on its own, whoever owns the row or holds a link to it', async () => {
    // An ordinary shared canvas turned into a template, which the product can never do, so that only
    // each reader's own rule is left to refuse it.
    const doc = await compose(member, memberProject);
    await setFlag('features.canvas_sharing', true);
    const share = (
      await as(member.token).post(`/canvas/documents/${doc}/shares`, { role: 'viewer' }).expect(201)
    ).body as { token: string };
    const link = `/api/v1/shared/canvas/${share.token}`;
    const inList = async () =>
      CanvasDocumentList.parse(
        (await as(member.token).get('/canvas/documents').expect(200)).body,
      ).data.some((d) => d.id === doc);
    const live = () => h.app.get(RealtimeService).load(doc);
    expect(await inList()).toBe(true);
    await request(server()).get(link).expect(200);
    expect((await live()).elements).not.toHaveLength(0);

    await expect(
      h.db.sql`UPDATE canvas_documents SET kind = 'template' WHERE id = ${doc}`,
    ).rejects.toThrow(/canvas_documents_template_ck/);
    await h.db.sql`ALTER TABLE canvas_documents DROP CONSTRAINT canvas_documents_template_ck`;
    try {
      await h.db.sql`UPDATE canvas_documents SET kind = 'template' WHERE id = ${doc}`;
      await as(member.token).get(`/canvas/documents/${doc}`).expect(404);
      expect(await inList()).toBe(false);
      await request(server()).get(link).expect(404);
      await expect(live()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    } finally {
      await h.db.sql`UPDATE canvas_documents SET kind = 'infinite' WHERE id = ${doc}`;
      await h.db.sql`
        ALTER TABLE canvas_documents ADD CONSTRAINT canvas_documents_template_ck CHECK (
          kind <> 'template' OR (project_id IS NULL AND owner_user_id = '7a7e11b0-0000-4000-8000-000000000001'))`;
    }
  });
});

describe('fill from a board', () => {
  let board: string;
  const photos: string[] = [];
  beforeAll(async () => {
    const [b] = await h.db.sql<{ id: string }[]>`
      INSERT INTO boards (owner_user_id, name) VALUES (${member.userId}, 'Living ideas') RETURNING id`;
    board = b!.id;
    for (let i = 0; i < 3; i++) {
      const f = await picture(member.userId);
      const [row] = await h.db.sql<{ id: string }[]>`
        INSERT INTO board_items (board_id, kind, file_id, sort_order, added_by_user_id)
        VALUES (${board}, 'own_photo', ${f}, ${i}, ${member.userId}) RETURNING id`;
      photos.push(row!.id);
    }
    await h.db.sql`
      INSERT INTO board_items (board_id, kind, swatch, sort_order, added_by_user_id)
      VALUES (${board}, 'colour_swatch', '{"hex":"#6f7358","name":"Olive"}'::jsonb, 3, ${member.userId})`;
  });
  const fill = async (doc: string, apply: boolean) =>
    CanvasSlotFillResult.parse(
      (
        await as(member.token)
          .post(`/canvas/documents/${doc}/fill-from-board`, { board_id: board, apply })
          .expect(200)
      ).body,
    );

  it('shows the plan without writing, the same every time, then writes exactly that', async () => {
    const doc = (await copy(template)).id;
    const before = await full(member, doc);
    const places = slots(before.elements).map((s) => s.id);
    const plan = await fill(doc, false);
    expect(plan.result).toBeNull();
    expect(plan.slots_left).toBe(0);
    expect(plan.assignments.map((a) => a.slot_id)).toEqual(places);
    expect(plan.assignments.slice(0, 2).map((a) => a.item_id)).toEqual(photos.slice(0, 2));
    expect(await fill(doc, false)).toEqual(plan);
    expect(await full(member, doc)).toEqual(before);

    const done = await fill(doc, true);
    expect(done.assignments).toEqual(plan.assignments);
    expect(done.result!.version).toBe(before.document.version + 1);
    const after = await full(member, doc);
    const inside = (slot: string) => after.elements.filter((e) => e.parent_id === slot);
    // The stand-in is gone, the member's own picture is whole and centred in its place.
    expect(inside(places[0]!)).toHaveLength(1);
    const pic = inside(places[0]!)[0]!;
    expect(pic.props.board_item_id).toBe(photos[0]);
    expect(pic.h).toBeCloseTo(100, 3);
    expect(pic.w / pic.h).toBeCloseTo(1200 / 900, 2);
    expect(pic.x).toBeCloseTo((200 - pic.w) / 2, 3);
    expect(inside(places[2]!)[0]).toMatchObject({ type: 'swatch', props: { hex: '#6f7358' } });

    // Nothing is empty any more, so asking again changes nothing.
    expect(await fill(doc, true)).toEqual({ assignments: [], slots_left: 0, result: null });
  });

  it('leaves a place alone once the member put something of their own in it', async () => {
    const doc = (await copy(template)).id;
    const before = await full(member, doc);
    const first = slots(before.elements)[0]!;
    const mine = randomUUID();
    await as(member.token)
      .post(`/canvas/documents/${doc}/ops`, {
        base_version: before.document.version,
        ops: [
          {
            op: 'create',
            element: {
              id: mine,
              type: 'sticky',
              parent_id: first.id,
              z: 9,
              x: 0,
              y: 0,
              w: 40,
              h: 40,
              rotation: 0,
              props: { text: 'My idea' },
              locked: false,
            },
          },
        ],
      })
      .expect(200);
    const done = await fill(doc, true);
    expect(done.assignments.map((a) => a.slot_id)).not.toContain(first.id);
    expect((await full(member, doc)).elements.map((e) => e.id)).toContain(mine);
  });

  it('never puts an item that is already on the canvas in a second place', async () => {
    const doc = (await copy(template)).id;
    await as(member.token)
      .post(`/canvas/documents/${doc}/import`, {
        source: 'board_item',
        item_id: photos[0],
        x: 2000,
        y: 0,
      })
      .expect(201);
    const plan = await fill(doc, false);
    expect(plan.assignments.slice(0, 2).map((a) => a.item_id)).toEqual(photos.slice(1));
  });

  it('is the owner’s board on a canvas they may edit, and nobody else’s', async () => {
    const doc = (await copy(template)).id;
    const body = { board_id: board, apply: false };
    await as(other.token).post(`/canvas/documents/${doc}/fill-from-board`, body).expect(404);
    const theirs = await compose(other, await project(other, 'My flat'));
    await as(other.token).post(`/canvas/documents/${theirs}/fill-from-board`, body).expect(404);
  });

  it('puts the templates closest to a board first and says what matched', async () => {
    const plain = await importDoc(draftDoc, {
      title: 'Plain',
      style_slugs: [],
      room_types: ['bedroom'],
    });
    await admin(ops).post(`/${plain.id}/publish`).expect(200);
    // Newest first without a board, so the order below is the board's doing.
    expect((await listed()).map((t) => t.id)).toEqual([plain.id, template]);
    const [d] = await h.db.sql<{ id: string }[]>`
      SELECT studio_design_id AS id FROM library_assets WHERE id = ${licensed.asset}`;
    await h.db.sql`UPDATE library_assets SET room_type = 'living' WHERE id = ${licensed.asset}`;
    await h.db.sql`
      INSERT INTO board_items (board_id, kind, studio_design_id, sort_order, added_by_user_id)
      VALUES (${board}, 'library_design', ${d!.id}, 4, ${member.userId})`;
    const ranked = await listed(`?board_id=${board}`);
    expect(ranked.map((t) => [t.id, t.matches])).toEqual([
      [template, { styles: [], rooms: ['living'] }],
      [plain.id, { styles: [], rooms: [] }],
    ]);
    await as(other.token).get(`/canvas/templates?board_id=${board}`).expect(404);
  });
});

describe('the switch', () => {
  it('off: every member route answers 404, a write adds no page or place, and none is lost', async () => {
    const doc = (await copy(template)).id;
    const before = await full(member, doc);
    const page = before.elements.find((e) => e.props.artboard)!;
    await setFlag('features.smc_templates', false);
    try {
      for (const path of [
        '',
        `/${template}`,
        `/${template}/files/${licensed.file}?variant=display`,
      ])
        expect(
          codeOf((await as(member.token).get(`/canvas/templates${path}`).expect(404)).body),
        ).toBe('FEATURE_OFF');
      for (const [path, body] of [
        [`/canvas/templates/${template}/apply`, { home_project_id: memberProject }],
        [`/canvas/documents/${doc}/fill-from-board`, { board_id: randomUUID(), apply: false }],
      ] as const)
        expect(
          codeOf((await as(member.token).post(path, body, randomUUID()).expect(404)).body),
        ).toBe('FEATURE_OFF');
      const added = el('frame', {
        props: {
          name: 'New',
          artboard: scene.artboard('a4'),
          slot: { kind_hint: 'image', order: 5 },
        },
      });
      await as(member.token)
        .post(`/canvas/documents/${doc}/ops`, {
          base_version: before.document.version,
          ops: [
            { op: 'create', element: added },
            { op: 'update', id: page.id, fields: { props: { name: 'Renamed' } } },
          ],
        })
        .expect(200);
      const after = await full(member, doc);
      expect(after.elements.find((e) => e.id === added.id)!.props).toEqual({ name: 'New' });
      expect(after.elements.find((e) => e.id === page.id)!.props).toEqual({
        name: 'Renamed',
        artboard: page.props.artboard,
      });
      // Staff can still prepare the first set.
      await admin(ops).get().expect(200);
    } finally {
      await setFlag('features.smc_templates', true);
    }
  });
});

describe('filtering templates (MB-02 AC-4)', () => {
  it('returns exactly the templates of the chosen room and style, in 20 queries', async () => {
    await h.db.sql`UPDATE styles SET status = 'active' WHERE slug IN ('minimal', 'contemporary')`;
    const made: [string, string, string][] = [
      ['kitchen', 'japandi', 'kitchen'],
      ['kitchen', 'minimal', 'kitchen'],
      ['living', 'minimal', 'living'],
      ['living', 'industrial', 'living'],
      ['bedroom', 'japandi', 'bedroom'],
      ['bedroom', 'contemporary', 'bedroom'],
    ];
    for (const [category, style, room] of made) {
      const t = await importDoc(draftDoc, {
        title: `${style} ${room}`,
        category,
        style_slugs: [style],
        room_types: [room],
      });
      await admin(ops).post(`/${t.id}/publish`).expect(200);
    }
    const all = await listed();
    expect(all.length).toBeGreaterThanOrEqual(made.length);
    const styles = ['japandi', 'minimal', 'industrial', 'contemporary'];
    const rooms = ['living', 'kitchen', 'bedroom'];
    const queries: { style?: string; room?: string }[] = [
      ...rooms.map((room) => ({ room })),
      ...styles.map((style) => ({ style })),
      ...rooms.flatMap((room) => styles.map((style) => ({ room, style }))),
      { room: 'dining' },
    ];
    expect(queries).toHaveLength(20);
    let matched = 0;
    for (const { style, room } of queries) {
      const q = new URLSearchParams({ ...(room ? { room } : {}), ...(style ? { style } : {}) });
      const got = await listed(`?${q.toString()}`);
      const want = all.filter(
        (t) =>
          (!room || (t.room_types as string[]).includes(room)) &&
          (!style || t.styles.some((s) => s.slug === style)),
      );
      expect(got.map((t) => t.id).sort(), q.toString()).toEqual(want.map((t) => t.id).sort());
      matched += got.length;
    }
    expect(matched).toBeGreaterThan(0);
  });
});
