import { createHash, randomUUID } from 'node:crypto';
import {
  CLIENT_FEATURE,
  ErrorEnvelope,
  HEADER,
  ReferenceAnalysis,
  RoomPhotoSet,
  WorkspaceProject,
  WorkspaceRun,
} from '@tatva/contracts';
import { LIBRARY_HOLDER_USER_ID } from '@tatva/db';
import { type Storage } from '@tatva/storage';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE } from '../src/infra/infra.module';
import { IdeasService } from '../src/modules/ideas/ideas.service';
import { WorkspaceReferencesService } from '../src/modules/workspace/workspace-references.service';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * AI-07: a reference from a saved idea or a moodboard, the rights rule, the parts and the member's
 * words. No model is called: runs are only queued. Object storage is a map in memory.
 */

let h: Harness;
let ho: { token: string; userId: string };
let other: { token: string; userId: string };
/** The Design Library tests' own member: new designs are limited per member. */
let fan: { token: string; userId: string };
let routes: Record<string, Record<string, unknown>>;
let providers: Record<string, Record<string, unknown>>;
let aiNotice: string;

const server = () => h.app.getHttpServer();
const code = (body: unknown) => ErrorEnvelope.parse(body).error;
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const api = (method: 'get' | 'post' | 'patch' | 'delete', path: string, token: string) => {
  const agent = request(server());
  return agent[method](`/api/v1${path}`).set(bearer(token)).set('Idempotency-Key', randomUUID());
};

async function file(
  owner: string,
  purpose: 'ai_input' | 'ai_reference' | 'ai_output' = 'ai_reference',
  size = { width: 1200, height: 900 },
): Promise<string> {
  const id = randomUUID();
  const key = `files/${id}/display.jpg`;
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       variants, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
    VALUES (${id}, ${owner}, ${purpose}::file_purpose, 'private', ${key}, 'image/jpeg', 2048, ${size.width}, ${size.height},
            ${createHash('sha256').update(id).digest('hex')},
            ${JSON.stringify({ original: key, display: key, thumb: key })}::jsonb, 'clean', 'pending', true, now(),
            ${purpose === 'ai_output' ? 'ai_output' : 'user_upload'})`;
  return id;
}

async function newProject(m: { token: string; userId: string }): Promise<WorkspaceProject> {
  const files = [await file(m.userId, 'ai_input')];
  const set = RoomPhotoSet.parse(
    (await api('post', '/rooms/photo-sets', m.token).send({ file_ids: files }).expect(201)).body,
  );
  const res = await api('post', '/workspace/projects', m.token)
    .send({ source_photo_set_id: set.id })
    .expect(201);
  return WorkspaceProject.parse(res.body);
}

const from = (
  token: string,
  projectId: string,
  source: { kind: 'idea' | 'moodboard_item' | 'collection_item'; id: string },
  role = 'style',
) =>
  api('post', `/workspace/projects/${projectId}/references`, token)
    .set(
      HEADER.clientFeatures,
      `${CLIENT_FEATURE.aiReferences},${CLIENT_FEATURE.libraryReferences}`,
    )
    .send({ source, role });
const board = (token: string, projectId: string, documentId: string) =>
  api('post', `/workspace/projects/${projectId}/references/from-moodboard`, token)
    .set(HEADER.clientFeatures, CLIENT_FEATURE.aiReferences)
    .send({ document_id: documentId });
const objects = new Map<string, Buffer>();

async function moodboard(owner: string, pictures: { file: string; w: number; h: number }[]) {
  const [d] = await h.db.sql<{ id: string }[]>`
    INSERT INTO canvas_documents (owner_user_id, title) VALUES (${owner}, 'Board') RETURNING id`;
  const items: string[] = [];
  for (const [i, p] of pictures.entries()) {
    const [e] = await h.db.sql<{ id: string }[]>`
      INSERT INTO canvas_elements (document_id, type, z, x, y, w, h, file_id, created_by)
      VALUES (${d!.id}, 'image', ${i + 1}, ${i * 10}, 0, ${p.w}, ${p.h}, ${p.file}, ${owner})
      RETURNING id`;
    items.push(e!.id);
  }
  return { id: d!.id, items };
}
async function swatches(owner: string, documentId: string, hexes: string[], hidden = false) {
  for (const [i, hex] of hexes.entries()) {
    await h.db.sql`
      INSERT INTO canvas_elements (document_id, type, z, x, y, w, h, props, hidden, created_by)
      VALUES (${documentId}, 'swatch', ${100 + i}, ${i * 10}, 0, 10, 10,
              ${JSON.stringify({ hex })}::text::jsonb, ${hidden}, ${owner})`;
  }
}
const reading = ReferenceAnalysis.parse({
  palette: ['#aa8866', '#ffffff'],
  materials: ['oak'],
  furniture: [],
  lighting: [],
  style_words: ['calm'],
  style_match: null,
  composition: { view: 'wide', height: 'eye_level' },
  mood: [],
  contains_people: false,
  contains_text: false,
  contains_logo_or_brand: false,
  refusal: null,
  notes: [],
  flags: { injection_suspected: false },
});

const add = (token: string, projectId: string, fileId: string, role = 'style') =>
  api('post', `/workspace/projects/${projectId}/references`, token).send({ file_id: fileId, role });

async function aiConsent(token: string) {
  const res = await api('post', '/me/consents', token).send({
    action: 'given',
    consents: [{ notice_id: aiNotice, purposes: ['ai_processing'] }],
  });
  if (res.status >= 300) throw new Error(`consent ${res.status}`);
}

const refRuns = (userId: string) =>
  h.db.sql<{ id: string; params: { member_references?: unknown[] } }[]>`
    SELECT id, params FROM ai_runs WHERE user_id = ${userId} AND capability = 'reference_analysis'
     ORDER BY created_at`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 7 });
  const member = memberFactory(h, '98771');
  ho = await member('Kavya Rao', 'homeowner');
  other = await member('Rohan Das', 'homeowner');
  fan = await member('Meera Iyer', 'homeowner');
  const [n] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM legal_notices WHERE kind = 'ai_processing'`;
  aiNotice = n!.id;
  await setting('features.ai', { enabled: true });
  for (const m of [ho, other, fan]) await aiConsent(m.token);
  const [r] = await h.db.sql<{ value: Record<string, Record<string, unknown>> }[]>`
    SELECT value FROM settings WHERE key = 'ai.routes'`;
  routes = {
    ...r!.value,
    room_redesign: { primary: 'fake', model_id: 'fake-image-1', region: 'local' },
    design_spec: { primary: 'fake', model_id: 'fake-text-1', region: 'local' },
    reference_analysis: { primary: 'fake', model_id: 'fake-text-1', region: 'local' },
  };
  const [p] = await h.db.sql<{ value: Record<string, Record<string, unknown>> }[]>`
    SELECT value FROM settings WHERE key = 'ai.providers'`;
  providers = { ...p!.value, fake: { enabled: true } };
});

beforeAll(() => {
  const storage = h.app.get<Storage>(STORAGE);
  vi.spyOn(storage, 'read').mockImplementation((key) =>
    Promise.resolve(objects.get(key) ?? Buffer.from('jpg')),
  );
  vi.spyOn(storage, 'write').mockImplementation((key, b) => {
    objects.set(key, b);
    return Promise.resolve();
  });
  vi.spyOn(storage, 'remove').mockImplementation((key) => {
    objects.delete(key);
    return Promise.resolve();
  });
});

afterAll(async () => {
  await h?.close();
});

beforeEach(async () => {
  const rl = await h.valkey.keys('rl:*');
  if (rl.length) await h.valkey.del(...rl);
  await setting('features.ai', { enabled: true });
  await setting('features.flags', { overrides: {} });
  await setting('features.mvx_ai_references', { enabled: true });
  await setting('ai.capabilities', {
    room_analysis: true,
    design_brief: false,
    room_redesign: true,
    moodboard: false,
    design_spec: true,
    reference_analysis: true,
  });
  await setting('ai.routes', routes);
  await setting('ai.providers', providers);
  await setting('ai.kill_switch', false);
  await setting('ai.paused_capabilities', []);
  await setting('ai.workspace', {
    max_concepts: 4,
    max_references: 3,
    prompt_max_chars: 1000,
    edit_feather_px: 8,
  });
  await h.db.sql`DELETE FROM settings WHERE key IN ('ai.limits', 'ai.envelope_paise_month')`;
  await h.db
    .sql`UPDATE ai_runs SET status = 'cancelled' WHERE status IN ('queued', 'running', 'partial')`;
});

describe('a reference from the Design Library', () => {
  /** A published library picture in a live collection, licensed with or without Tatva AI use. */
  async function libraryItem(
    aiUse: boolean,
  ): Promise<{ item: string; asset: string; file: string }> {
    const f = randomUUID();
    const key = `files/${f}/display.jpg`;
    await h.db.sql`
      INSERT INTO files (id, owner_user_id, purpose, storage_key, mime, size_bytes, width, height, sha256,
                         scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind,
                         rights, variants)
      VALUES (${f}, ${LIBRARY_HOLDER_USER_ID}, 'library_asset', ${key}, 'image/jpeg', 2048, 1200, 900,
              ${createHash('sha256').update(f).digest('hex')}, 'clean', 'approved', true, now(),
              'tatva_owned', '{"licence_id":"tatva-assignment"}'::jsonb,
              ${JSON.stringify({ original: key, display: key, thumb: key })}::jsonb)`;
    const tag = f.slice(0, 8);
    const [staff] = await h.db.sql<{ id: string }[]>`
      INSERT INTO staff (email, name, role) VALUES (${`${tag}@example.test`}, 'Curator', 'ops') RETURNING id`;
    const [lic] = await h.db.sql<{ id: string; source_id: string }[]>`
      WITH src AS (
        INSERT INTO content_sources (channel, name) VALUES ('tatva_editorial', ${`Library ${tag}`})
        RETURNING id)
      INSERT INTO content_licences (source_id, licence_type, rights_holder, allowed_display,
                                    allowed_commercial, allowed_edit, allowed_ai_features,
                                    attribution_required, attribution_text, starts_at, review_due_at)
      SELECT id, 'tatva-assignment', 'Tatva Environment', true, true, true, ${aiUse}, true,
             'Test picture', now() - interval '1 day', now() + interval '180 days' FROM src
      RETURNING id, source_id`;
    const [d] = await h.db.sql<{ id: string }[]>`
      INSERT INTO studio_designs (source_kind, file_id, category_id, title, attribution, status, published_at)
      VALUES ('licensed', ${f}, (SELECT id FROM studio_categories WHERE slug = 'modular-kitchens'),
              'Test kitchen', '{"label":"tatva_editorial"}'::jsonb, 'published', now()) RETURNING id`;
    const [a] = await h.db.sql<{ id: string }[]>`
      INSERT INTO library_assets (status, source_id, licence_id, file_id, title, category_id, checklist,
                                  studio_design_id, published_at)
      VALUES ('published', ${lic!.source_id}, ${lic!.id}, ${f}, 'Test kitchen',
              (SELECT id FROM studio_categories WHERE slug = 'modular-kitchens'), '{}'::jsonb,
              ${d!.id}, now()) RETURNING id`;
    const [node] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM taxonomy_nodes WHERE kind = 'rooms' AND slug = 'kitchen' AND parent_id IS NULL`;
    const [c] = await h.db.sql<{ id: string }[]>`
      INSERT INTO collections (slug, title, kind, primary_node_id, status, published_at, created_by_staff_id)
      VALUES (${`test-${tag}`}, 'Test kitchens', 'taxonomy', ${node!.id}, 'live', now(), ${staff!.id})
      RETURNING id`;
    const [it] = await h.db.sql<{ id: string }[]>`
      INSERT INTO collection_items (collection_id, studio_design_id, position, added_by_staff_id)
      VALUES (${c!.id}, ${d!.id}, 1, ${staff!.id}) RETURNING id`;
    return { item: it!.id, asset: a!.id, file: f };
  }
  const detail = async (id: string, knows = true) => {
    const req = request(server()).get(`/api/v1/collections/items/${id}`);
    if (knows) void req.set(HEADER.clientFeatures, CLIENT_FEATURE.libraryReferences);
    return (await req.expect(200)).body as Record<string, unknown>;
  };
  beforeEach(async () => {
    await setting('features.design_collections', { enabled: true });
    await setting('features.mvx_ai_designer_entry', { enabled: true });
  });

  it('takes an allowed picture as a private copy, and only a build that knows is told of it', async () => {
    const p = await newProject(fan);
    const { item, file: original } = await libraryItem(true);
    expect((await detail(item)).ai_reference).toBe(true);
    expect(await detail(item, false)).not.toHaveProperty('ai_reference');
    const source = { kind: 'collection_item' as const, id: item };
    const res = await from(fan.token, p.id, source).expect(201);
    const [ref] = WorkspaceProject.parse(res.body).references;
    expect(ref).toMatchObject({ role: 'style', source });
    expect(ref!.file_id).not.toBe(original);
    // A build that reads ideas and moodboards, but not this kind, gets the reference without it.
    const old = await api('get', `/workspace/projects/${p.id}`, fan.token)
      .set(HEADER.clientFeatures, CLIENT_FEATURE.aiReferences)
      .expect(200);
    expect(old.body.references).toHaveLength(1);
    expect(old.body.references[0]).not.toHaveProperty('source');
    // A server from before this answers `source` as it is stored: it must not find the new kind there.
    const [row] = await h.db.sql`
      SELECT source, collection_item_id FROM workspace_references WHERE id = ${ref!.id}`;
    expect(row).toEqual({ source: null, collection_item_id: item });
    const again = await from(fan.token, p.id, source).expect(400);
    expect(code(again.body)).toMatchObject({ details: { issues: [{ rule: 'duplicate' }] } });
  });

  it('asks for the rights again when a run starts, and says so once they are withdrawn', async () => {
    const p = await newProject(fan);
    const { item, asset } = await libraryItem(true);
    const res = await from(fan.token, p.id, { kind: 'collection_item', id: item }).expect(201);
    const id = WorkspaceProject.parse(res.body).references[0]!.id;
    await h.db.sql`
      UPDATE workspace_references SET analysis_status = 'ready', analysis = ${JSON.stringify(reading)}::jsonb
       WHERE id = ${id}`;
    const references = h.app.get(WorkspaceReferencesService);
    expect((await references.forGeneration(p.id, 'balanced')).references).toHaveLength(1);
    await h.db
      .sql`UPDATE library_assets SET expires_at = now() - interval '1 minute' WHERE id = ${asset}`;
    await expect(references.forGeneration(p.id, 'balanced')).rejects.toMatchObject({
      details: { reason: 'library_rights' },
    });
    await h.db.sql`UPDATE workspace_references SET analysis_status = 'failed' WHERE id = ${id}`;
    const retry = await api('patch', `/workspace/projects/${p.id}/references/${id}`, fan.token)
      .send({ retry: true })
      .expect(403);
    expect(code(retry.body).details).toMatchObject({ reason: 'library_rights' });
    await api('delete', `/workspace/projects/${p.id}/references/${id}`, fan.token);
    expect((await references.forGeneration(p.id, 'balanced')).references).toHaveLength(0);
  });

  it('refuses a picture whose licence does not allow it, and one no longer shown', async () => {
    const p = await newProject(fan);
    const closed = await libraryItem(false);
    expect(await detail(closed.item)).not.toHaveProperty('ai_reference');
    const refused = await from(fan.token, p.id, {
      kind: 'collection_item',
      id: closed.item,
    }).expect(403);
    expect(code(refused.body).details).toMatchObject({ reason: 'reference_rights' });
    const gone = await libraryItem(true);
    await h.db
      .sql`UPDATE library_assets SET expires_at = now() - interval '1 minute' WHERE id = ${gone.asset}`;
    await from(fan.token, p.id, { kind: 'collection_item', id: gone.item }).expect(404);
  });

  it('says and takes nothing while references or the designer are off', async () => {
    const p = await newProject(fan);
    const { item } = await libraryItem(true);
    for (const id of ['mvx_ai_references', 'mvx_ai_designer_entry', 'ai_workspace']) {
      await setting('features.flags', { overrides: { [id]: false } });
      expect(await detail(item)).not.toHaveProperty('ai_reference');
      await from(fan.token, p.id, { kind: 'collection_item', id: item }).expect(404);
    }
    await setting('features.flags', { overrides: {} });
    expect((await detail(item)).ai_reference).toBe(true);
  });
});

describe('AI-07 a reference from an idea', () => {
  const idea = (fileId: string) =>
    vi
      .spyOn(h.app.get(IdeasService), 'detail')
      .mockResolvedValue({ image: { file_id: fileId } } as never);

  it('refuses a picture its owner has not allowed, on the server, and copies nothing', async () => {
    const p = await newProject(ho);
    idea(await file(other.userId));
    const before = objects.size;
    const id = randomUUID();
    const rights = await api('get', `/ideas/${id}/reference-rights`, ho.token).expect(200);
    expect(rights.body).toEqual({ allowed: false, reason: 'not_allowed' });
    const refused = await from(ho.token, p.id, { kind: 'idea', id }).expect(403);
    expect(code(refused.body)).toMatchObject({
      code: 'FORBIDDEN',
      details: { reason: 'reference_rights' },
    });
    expect(objects.size).toBe(before);
    expect(await refRuns(ho.userId)).toHaveLength(0);
  });

  it('takes an allowed picture as a private copy that says where it came from', async () => {
    const p = await newProject(ho);
    const original = await file(ho.userId);
    idea(original);
    const id = randomUUID();
    expect((await api('get', `/ideas/${id}/reference-rights`, ho.token)).body).toEqual({
      allowed: true,
    });
    const res = await from(ho.token, p.id, { kind: 'idea', id }, 'colour').expect(201);
    const [ref] = WorkspaceProject.parse(res.body).references;
    expect(ref).toMatchObject({ role: 'colour', source: { kind: 'idea', id } });
    expect(ref!.file_id).not.toBe(original);
    const [copy] = await h.db.sql`
      SELECT owner_user_id, purpose::text AS purpose FROM files WHERE id = ${ref!.file_id}`;
    expect(copy).toMatchObject({ owner_user_id: ho.userId, purpose: 'ai_reference' });
    // An installed app is given the shape it knows.
    const old = await api('get', `/workspace/projects/${p.id}`, ho.token).expect(200);
    expect(old.body.references[0]).not.toHaveProperty('source');
    expect(code((await from(ho.token, p.id, { kind: 'idea', id }).expect(400)).body)).toMatchObject(
      {
        details: { issues: [{ rule: 'duplicate' }] },
      },
    );
  });

  it("follows the picture's rights record: Tatva AI use allowed, and in force now", async () => {
    const p = await newProject(ho);
    const licensed = async (aiUse: boolean, ends: string) => {
      const f = await file(other.userId);
      await h.db.sql`
        WITH src AS (
          INSERT INTO content_sources (channel, name) VALUES ('tatva_editorial', 'Tatva editorial (AI-07)')
          RETURNING id),
        lic AS (
          INSERT INTO content_licences (source_id, licence_type, rights_holder, allowed_commercial,
                                        allowed_edit, allowed_ai_features, attribution_required,
                                        attribution_text, starts_at, expires_at, review_due_at)
          SELECT id, 'tatva-assignment', 'Tatva Environment', true, true, ${aiUse}, true,
                 'Test picture', now() - interval '30 days', now() + ${ends}::interval,
                 now() + interval '180 days' FROM src RETURNING id, source_id)
        INSERT INTO library_assets (status, source_id, licence_id, file_id, title)
        SELECT 'licensed', source_id, id, ${f}, 'Test room' FROM lic`;
      return f;
    };
    // [Tatva AI use, when the licence ends, the answer]
    const cases: [boolean, string, number][] = [
      [false, '30 days', 403],
      [true, '-1 day', 403],
      [true, '30 days', 201],
    ];
    for (const [aiUse, ends, status] of cases) {
      idea(await licensed(aiUse, ends));
      const id = randomUUID();
      const rights = await api('get', `/ideas/${id}/reference-rights`, ho.token).expect(200);
      expect(rights.body).toMatchObject({ allowed: status === 201 });
      await from(ho.token, p.id, { kind: 'idea', id }).expect(status);
    }
  });

  it('is not there while the switch is off', async () => {
    const p = await newProject(ho);
    await setting('features.mvx_ai_references', { enabled: false });
    await from(ho.token, p.id, { kind: 'idea', id: randomUUID() }).expect(404);
    await api('get', `/ideas/${randomUUID()}/reference-rights`, ho.token).expect(404);
    await board(ho.token, p.id, randomUUID()).expect(404);
  });
});

describe('AI-07 one picture for each part, two for style', () => {
  it('gives a part to one of several pictures added at once', async () => {
    const p = await newProject(ho);
    const files = await Promise.all(Array.from({ length: 4 }, () => file(ho.userId)));
    const res = await Promise.all(
      files.map((f) =>
        add(ho.token, p.id, f, 'colour').set(HEADER.clientFeatures, CLIENT_FEATURE.aiReferences),
      ),
    );
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM workspace_references
       WHERE project_id = ${p.id} AND role = 'colour' AND deleted_at IS NULL`;
    expect(n!.n).toBe(1);
    expect(res.filter((r) => r.status === 201)).toHaveLength(1);
  });

  it('holds for a client that knows the rule, and not for an installed app', async () => {
    const p = await newProject(ho);
    await add(ho.token, p.id, await file(ho.userId), 'colour').expect(201);
    const second = await add(ho.token, p.id, await file(ho.userId), 'colour')
      .set(HEADER.clientFeatures, CLIENT_FEATURE.aiReferences)
      .expect(400);
    expect(code(second.body)).toMatchObject({ details: { issues: [{ rule: 'role_taken' }] } });
    await add(ho.token, p.id, await file(ho.userId), 'colour').expect(201);
  });
});

describe('AI-07 rights asked again when a run starts', () => {
  const references = () => h.app.get(WorkspaceReferencesService);
  const ready = (projectId: string) => h.db.sql`
    UPDATE workspace_references SET analysis_status = 'ready',
           analysis = ${JSON.stringify(reading)}::text::jsonb WHERE project_id = ${projectId}`;
  const withdraw = (fileId: string) => h.db.sql`
    UPDATE library_assets SET expires_at = now() - interval '1 minute' WHERE file_id = ${fileId}`;
  async function licensed(): Promise<string> {
    const f = await file(other.userId);
    await h.db.sql`
      WITH src AS (
        INSERT INTO content_sources (channel, name) VALUES ('tatva_editorial', ${`Rights ${f}`}) RETURNING id),
      lic AS (
        INSERT INTO content_licences (source_id, licence_type, rights_holder, allowed_commercial, allowed_edit,
                                      allowed_ai_features, attribution_required, attribution_text, starts_at,
                                      review_due_at)
        SELECT id, 'tatva-assignment', 'Tatva Environment', true, true, true, true, 'Test picture',
               now() - interval '1 day', now() + interval '180 days' FROM src RETURNING id, source_id)
      INSERT INTO library_assets (status, source_id, licence_id, file_id, title)
      SELECT 'licensed', source_id, id, ${f}, 'Test room' FROM lic`;
    return f;
  }

  it('refuses a moodboard picture whose rights were withdrawn, and never a picture of their own', async () => {
    const outside = await licensed();
    const own = await file(fan.userId);
    const doc = await moodboard(fan.userId, [
      { file: outside, w: 400, h: 400 },
      { file: own, w: 200, h: 200 },
    ]);
    const p = await newProject(fan);
    const added = WorkspaceProject.parse((await board(fan.token, p.id, doc.id).expect(201)).body);
    expect(added.references.map((r) => r.source?.id)).toEqual(doc.items);
    await ready(p.id);
    expect((await references().forGeneration(p.id, 'balanced')).references).toHaveLength(2);
    await withdraw(outside);
    await expect(references().forGeneration(p.id, 'balanced')).rejects.toMatchObject({
      details: { reason: 'library_rights' },
    });
    // Removing it is enough: the member's own picture has no rights record and needs none.
    const gone = added.references.find((r) => r.source?.id === doc.items[0])!;
    await api('delete', `/workspace/projects/${p.id}/references/${gone.id}`, fan.token);
    expect((await references().forGeneration(p.id, 'balanced')).references).toHaveLength(1);
  });

  it('refuses an idea whose rights were withdrawn', async () => {
    const outside = await licensed();
    vi.spyOn(h.app.get(IdeasService), 'detail').mockResolvedValue({
      image: { file_id: outside },
    } as never);
    const p = await newProject(fan);
    await from(fan.token, p.id, { kind: 'idea', id: randomUUID() }).expect(201);
    await ready(p.id);
    expect((await references().forGeneration(p.id, 'balanced')).references).toHaveLength(1);
    await withdraw(outside);
    await expect(references().forGeneration(p.id, 'balanced')).rejects.toMatchObject({
      details: { reason: 'library_rights' },
    });
  });
});

describe('AI-07 from a moodboard', () => {
  it('takes the same three largest pictures the member may use, once, with one reading', async () => {
    const mine = await Promise.all([1, 2, 3, 4].map(() => file(ho.userId)));
    const theirs = await file(other.userId);
    const doc = await moodboard(ho.userId, [
      { file: mine[0]!, w: 100, h: 100 },
      { file: theirs, w: 900, h: 900 },
      { file: mine[1]!, w: 400, h: 300 },
      { file: mine[2]!, w: 300, h: 300 },
      { file: mine[3]!, w: 200, h: 200 },
    ]);
    const want = [doc.items[2], doc.items[3], doc.items[4]];
    for (let i = 0; i < 5; i += 1) {
      const p = await newProject(ho);
      const before = (await refRuns(ho.userId)).length;
      const got = WorkspaceProject.parse((await board(ho.token, p.id, doc.id).expect(201)).body);
      expect(got.references.map((r) => r.source?.id)).toEqual(want);
      expect(got.references.map((r) => r.role)).toEqual(['style', 'colour', 'material']);
      expect(await refRuns(ho.userId)).toHaveLength(before + 1);
      const again = WorkspaceProject.parse((await board(ho.token, p.id, doc.id).expect(201)).body);
      expect(again.references).toHaveLength(3);
      expect(await refRuns(ho.userId)).toHaveLength(before + 1);
      await h.db.sql`UPDATE ai_runs SET status = 'cancelled' WHERE user_id = ${ho.userId}`;
    }
  });

  it('carries exactly the taken references into the redesign run, in 3 of 3 runs (QA-03 AC-4)', async () => {
    for (let i = 0; i < 3; i += 1) {
      const mine = await Promise.all([1, 2, 3, 4].map(() => file(ho.userId)));
      const theirs = await file(other.userId);
      const doc = await moodboard(ho.userId, [
        { file: mine[0]!, w: 100, h: 100 },
        { file: theirs, w: 900, h: 900 },
        { file: mine[1]!, w: 400, h: 300 },
        { file: mine[2]!, w: 300, h: 300 },
        { file: mine[3]!, w: 200, h: 200 },
      ]);
      const colours = [`#AA886${i}`, '#ffffff', `#1f2a3${i}`];
      await swatches(ho.userId, doc.id, colours);
      await swatches(ho.userId, doc.id, ['#00ff00'], true);
      const p = await newProject(ho);
      const taken = WorkspaceProject.parse((await board(ho.token, p.id, doc.id).expect(201)).body);
      expect(taken.references.map((r) => r.source?.id)).toEqual(doc.items.slice(2));
      // What the worker leaves after reading each picture.
      await h.db.sql`UPDATE workspace_references SET analysis_status = 'ready',
                     analysis = ${JSON.stringify(reading)}::text::jsonb WHERE project_id = ${p.id}`;
      const res = await api('post', `/workspace/projects/${p.id}/generations`, ho.token)
        .send({ settings: { preservation: 'flexible' }, concepts: 1 })
        .expect(202);
      const [run] = await h.db.sql<
        {
          params: {
            moodboard_document_ids?: string[];
            moodboard_palettes?: unknown;
            controls: { references: { reference_id: string; file_id: string }[] };
          };
        }[]
      >`SELECT params FROM ai_runs WHERE id = ${WorkspaceRun.parse(res.body).run_id}`;
      // QA-03 FR-2: the run says which moodboard the design came from.
      expect(run!.params.moodboard_document_ids).toEqual([doc.id]);
      // And the colours its picker showed, as the server read them: the hidden one is not shown.
      expect(run!.params.moodboard_palettes).toEqual([
        { document_id: doc.id, colours: colours.map((c) => c.toLowerCase()) },
      ]);
      const sent = run!.params.controls.references;
      expect(sent.map((r) => r.reference_id).sort()).toEqual(
        taken.references.map((r) => r.id).sort(),
      );
      expect(sent.map((r) => r.file_id).sort()).toEqual(
        taken.references.map((r) => r.file_id).sort(),
      );
      await h.db.sql`UPDATE ai_runs SET status = 'cancelled' WHERE user_id = ${ho.userId}`;
      await h.valkey.flushdb();
    }
  });

  it('a design with no moodboard behind it names none (QA-03 FR-2)', async () => {
    const p = await newProject(ho);
    await add(ho.token, p.id, await file(ho.userId)).expect(201);
    await h.db.sql`UPDATE workspace_references SET analysis_status = 'ready',
                   analysis = ${JSON.stringify(reading)}::text::jsonb WHERE project_id = ${p.id}`;
    const res = await api('post', `/workspace/projects/${p.id}/generations`, ho.token)
      .send({ settings: { preservation: 'flexible' }, concepts: 1 })
      .expect(202);
    const [run] = await h.db.sql<{ params: { controls: { references: object[] } } }[]>`
      SELECT params FROM ai_runs WHERE id = ${WorkspaceRun.parse(res.body).run_id}`;
    expect(run!.params.controls.references).toHaveLength(1);
    expect(run!.params).not.toHaveProperty('moodboard_document_ids');
    expect(run!.params).not.toHaveProperty('moodboard_palettes');
    await h.db.sql`UPDATE ai_runs SET status = 'cancelled' WHERE user_id = ${ho.userId}`;
    await h.valkey.flushdb();
  });

  it('keeps a press sent twice one run when the moodboard changes in between (QA-03 FR-2)', async () => {
    const doc = await moodboard(ho.userId, [{ file: await file(ho.userId), w: 100, h: 100 }]);
    await swatches(ho.userId, doc.id, ['#aa8866']);
    const p = await newProject(ho);
    await board(ho.token, p.id, doc.id).expect(201);
    await h.db.sql`UPDATE workspace_references SET analysis_status = 'ready',
                   analysis = ${JSON.stringify(reading)}::text::jsonb WHERE project_id = ${p.id}`;
    const press = async () =>
      WorkspaceRun.parse(
        (
          await api('post', `/workspace/projects/${p.id}/generations`, ho.token)
            .send({ settings: { preservation: 'flexible' }, concepts: 1 })
            .expect((r) => expect([200, 202]).toContain(r.status))
        ).body,
      ).run_id;
    const first = await press();
    await swatches(ho.userId, doc.id, ['#123456']);
    expect(await press()).toBe(first);
    await h.db.sql`UPDATE ai_runs SET status = 'cancelled' WHERE user_id = ${ho.userId}`;
    await h.valkey.flushdb();
  });

  it('records no colours of a moodboard the member can no longer open (QA-03 FR-2)', async () => {
    const doc = await moodboard(ho.userId, [{ file: await file(ho.userId), w: 100, h: 100 }]);
    await swatches(ho.userId, doc.id, ['#aa8866']);
    const p = await newProject(ho);
    await board(ho.token, p.id, doc.id).expect(201);
    await h.db.sql`UPDATE workspace_references SET analysis_status = 'ready',
                   analysis = ${JSON.stringify(reading)}::text::jsonb WHERE project_id = ${p.id}`;
    await h.db
      .sql`UPDATE canvas_documents SET owner_user_id = ${other.userId} WHERE id = ${doc.id}`;
    const res = await api('post', `/workspace/projects/${p.id}/generations`, ho.token)
      .send({ settings: { preservation: 'flexible' }, concepts: 1 })
      .expect(202);
    const [run] = await h.db.sql<{ params: object }[]>`
      SELECT params FROM ai_runs WHERE id = ${WorkspaceRun.parse(res.body).run_id}`;
    expect(run!.params).not.toHaveProperty('moodboard_palettes');
    await h.db.sql`UPDATE ai_runs SET status = 'cancelled' WHERE user_id = ${ho.userId}`;
    await h.valkey.flushdb();
  });

  it("is refused for somebody else's moodboard and for one with nothing usable", async () => {
    const p = await newProject(other);
    const mine = await moodboard(ho.userId, [{ file: await file(ho.userId), w: 9, h: 9 }]);
    await board(other.token, p.id, mine.id).expect(404);
    await from(other.token, p.id, { kind: 'moodboard_item', id: mine.items[0]! }).expect(404);
    const blocked = await moodboard(other.userId, [{ file: await file(ho.userId), w: 9, h: 9 }]);
    const res = await board(other.token, p.id, blocked.id).expect(400);
    expect(code(res.body)).toMatchObject({ details: { issues: [{ rule: 'no_usable_picture' }] } });
    await from(other.token, p.id, { kind: 'moodboard_item', id: blocked.items[0]! }).expect(403);
  });
});

describe("AI-07 the member's words", () => {
  it('replace what is taken for the part, as plain tags only', async () => {
    const p = await newProject(ho);
    const added = WorkspaceProject.parse(
      (await add(ho.token, p.id, await file(ho.userId)).expect(201)).body,
    );
    const ref = added.references[0]!.id;
    const patch = (words: string[]) =>
      api('patch', `/workspace/projects/${p.id}/references/${ref}`, ho.token).send({ words });
    await patch(['warm timber']).expect(409);
    await h.db.sql`
      UPDATE workspace_references SET analysis_status = 'ready', analysis = ${JSON.stringify(reading)}::jsonb
       WHERE id = ${ref}`;
    const res = await patch(['Warm timber', 'White walls!', '98765 43210']).expect(200);
    const after = WorkspaceProject.parse(res.body).references[0]!;
    expect(after.analysis).toMatchObject({
      style_words: ['warm-timber', 'white-walls'],
      materials: ['oak'],
    });
    await patch(['12345']).expect(400);
  });
});

describe('AI-07 too close to a reference (FR-6)', () => {
  it('is said on the run only to a client that knows the field', async () => {
    const p = await newProject(ho);
    const [run] = await h.db.sql<{ id: string }[]>`
      INSERT INTO ai_runs (user_id, capability, status, prompt_version, input_hash, consent_version,
                           data_left_india, output)
      VALUES (${ho.userId}, 'room_redesign', 'failed', 'test', ${'b'.repeat(64)}, 'v1', false,
              ${JSON.stringify({ notes: ['copied_reference'] })}::jsonb) RETURNING id`;
    await h.db.sql`
      INSERT INTO room_redesigns (run_id, user_id, project_id, base_version, source_file_id, request)
      VALUES (${run!.id}, ${ho.userId}, ${p.id}, 0, ${p.source_file_id}, '{}'::jsonb)`;
    const read = async (knows: boolean) => {
      const req = api('get', `/workspace/projects/${p.id}`, ho.token);
      if (knows) void req.set(HEADER.clientFeatures, CLIENT_FEATURE.aiReferences);
      return ((await req.expect(200)).body as { runs: object[] }).runs[0];
    };
    expect(await read(true)).toMatchObject({ copied_reference: true });
    const old = await read(false);
    expect(old).toBeDefined();
    expect(old).not.toHaveProperty('copied_reference');
  });
});
