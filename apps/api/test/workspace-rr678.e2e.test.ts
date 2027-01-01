import { createHash, randomUUID } from 'node:crypto';
import {
  AdminMatchReviews,
  ConceptSimilarProducts,
  ShopTheLook,
  RoomPhotoSet,
  VASTU_INTERPRETATIONS_NOTE,
  WorkspaceProject,
  WorkspaceRoomOptions,
  WorkspaceRun,
} from '@tatva/contracts';
import { LIBRARY_HOLDER_USER_ID } from '@tatva/db';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * RR-7 and RR-8 (Room Redesign v2): the room options route (budget band, the wall's direction and
 * the Vastu guidance for it) and the "Similar products" route of a concept. The project payload
 * stays as installed phones parse it. J-30 is stood in for by writing the spec, outputs and
 * versions as the worker does (as `workspace-generate.e2e.test.ts`). Every name is a TEST FIXTURE.
 */

let h: Harness;
let ho: { token: string; userId: string };
let other: { token: string; userId: string };
let routes: Record<string, Record<string, unknown>>;
let providers: Record<string, Record<string, unknown>>;
let aiNotice: string;

const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const api = (method: 'get' | 'post' | 'put' | 'patch', path: string, token: string) => {
  const agent = request(server());
  return agent[method](`/api/v1${path}`).set(bearer(token)).set('Idempotency-Key', randomUUID());
};
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

async function photo(
  owner: string,
  purpose: 'ai_input' | 'ai_output' | 'library_asset' = 'ai_input',
): Promise<string> {
  const id = randomUUID();
  const key = `files/${id}/display.jpg`;
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       variants, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
    VALUES (${id}, ${owner}, ${purpose}::file_purpose, 'private', ${key}, 'image/jpeg', 2048, 2000, 1500,
            ${sha(id)}, ${JSON.stringify({ original: key, display: key, thumb: key })}::jsonb, 'clean',
            'approved', true, now(), ${purpose === 'ai_output' ? 'ai_output' : 'user_upload'})`;
  return id;
}

async function newProject(m: { token: string; userId: string }): Promise<WorkspaceProject> {
  const files = [await photo(m.userId), await photo(m.userId)];
  const set = RoomPhotoSet.parse(
    (await api('post', '/rooms/photo-sets', m.token).send({ file_ids: files }).expect(201)).body,
  );
  const res = await api('post', '/workspace/projects', m.token)
    .send({ source_photo_set_id: set.id })
    .expect(201);
  return WorkspaceProject.parse(res.body);
}

const generate = (token: string, projectId: string, body: Record<string, unknown>) =>
  api('post', `/workspace/projects/${projectId}/generations`, token).send(body);
const options = async (token: string, projectId: string) =>
  WorkspaceRoomOptions.parse(
    (await api('get', `/workspace/projects/${projectId}/room-options`, token).expect(200)).body,
  );
const setOptions = async (token: string, projectId: string, body: Record<string, unknown>) =>
  WorkspaceRoomOptions.parse(
    (
      await api('patch', `/workspace/projects/${projectId}/room-options`, token)
        .send(body)
        .expect(200)
    ).body,
  );
const project = async (token: string, projectId: string) =>
  WorkspaceProject.parse(
    (await api('get', `/workspace/projects/${projectId}`, token).expect(200)).body,
  );
const controlsOf = async (runId: string) => {
  const [r] = await h.db.sql<{ params: unknown }[]>`SELECT params FROM ai_runs WHERE id = ${runId}`;
  const params = (typeof r!.params === 'string' ? JSON.parse(r!.params) : r!.params) as {
    controls: { prompt_text: string };
  };
  return params.controls;
};

/** What J-30 leaves: the spec with one direction per label, outputs and versions. */
async function workerResult(
  owner: string,
  projectId: string,
  runId: string,
  directions: { label: string; style_slug: string | null; materials: string[] }[],
): Promise<string[]> {
  const [run] = await h.db.sql<{ params: Record<string, unknown> | string }[]>`
    SELECT params FROM ai_runs WHERE id = ${runId}`;
  const params = (
    typeof run!.params === 'string' ? JSON.parse(run!.params) : run!.params
  ) as Record<string, unknown>;
  const spec = {
    spec_version: 1,
    ...(params.controls as Record<string, unknown>),
    directions: directions.map((d, i) => ({
      index: i + 1,
      label: d.label,
      style_slug: d.style_slug,
      palette: ['#efe8dc', '#c8a27a', '#111111'],
      materials: d.materials,
      furniture_language: ['low seating'],
      lighting: ['warm lamps'],
      why: [`Reason for ${d.label}.`],
    })),
    nonce: params.nonce,
    source: 'brief',
  };
  const [s] = await h.db.sql<{ id: string }[]>`
    INSERT INTO workspace_specs (project_id, user_id, spec, compiler_version, prompt_version, instruction_hash)
    VALUES (${projectId}, ${owner}, ${JSON.stringify(spec)}::jsonb, '2', 'c2', ${'a'.repeat(64)}) RETURNING id`;
  const ids: string[] = [];
  for (const [i, d] of directions.entries()) {
    const fileId = await photo(owner, 'ai_output');
    const [o] = await h.db.sql<{ id: string }[]>`
      INSERT INTO ai_run_outputs (run_id, variant_index, file_id, concept_label)
      VALUES (${runId}, ${i}, ${fileId}, ${d.label}) RETURNING id`;
    ids.push(o!.id);
  }
  await h.db.sql`
    UPDATE ai_runs SET status = 'done', spec_id = ${s!.id}, images_out = ${directions.length},
           finished_at = now(), reserved_paise = 0
     WHERE id = ${runId}`;
  return ids;
}

// ---- catalogue fixtures ------------------------------------------------------------------------

const productIds: Record<string, string> = {};

async function product(o: {
  key: string;
  maker: string;
  source: string;
  name: string;
  category: string;
  styles?: string[];
  materials?: string[];
  permission: string;
  provenance?: 'manufacturer_confirmed' | 'demo_template';
}) {
  const [p] = await h.db.sql<{ id: string }[]>`
    INSERT INTO catalogue_products (maker_id, slug, name, category, styles, materials, colours,
                                    review_state, source_id)
    VALUES (${o.maker}, ${o.key}, ${o.name}, ${o.category}, ${o.styles ?? []},
            ${o.materials ?? []}, ${[]}, 'approved', ${o.source})
    RETURNING id`;
  const provenance = o.provenance ?? 'manufacturer_confirmed';
  await h.db.sql`
    INSERT INTO catalogue_variants (product_id, code, label, width_mm, depth_mm, height_mm,
                                    front_access, size_provenance, size_evidence_ref)
    VALUES (${p!.id}, 'v0', 'TEST FIXTURE size', 1600, 2000, 400, 'none', ${provenance},
            ${provenance === 'demo_template' ? null : 'TEST FIXTURE spec sheet'})`;
  const file = await photo(LIBRARY_HOLDER_USER_ID, 'library_asset');
  await h.db.sql`
    INSERT INTO catalogue_product_images (product_id, file_id, permission_id, alt_text)
    VALUES (${p!.id}, ${file}, ${o.permission}, 'TEST FIXTURE photo')`;
  productIds[o.key] = p!.id;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  const member = memberFactory(h, '98771');
  ho = await member('Lakshmi Menon', 'homeowner');
  other = await member('Vikram Shah', 'homeowner');
  const [n] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM legal_notices WHERE kind = 'ai_processing'`;
  aiNotice = n!.id;
  await setting('features.ai', { enabled: true });
  for (const m of [ho, other])
    await api('post', '/me/consents', m.token)
      .send({ action: 'given', consents: [{ notice_id: aiNotice, purposes: ['ai_processing'] }] })
      .expect(201);
  const [r] = await h.db.sql<{ value: Record<string, Record<string, unknown>> }[]>`
    SELECT value FROM settings WHERE key = 'ai.routes'`;
  routes = {
    ...r!.value,
    room_redesign: { primary: 'fake', model_id: 'fake-image-1', region: 'local' },
    design_spec: { primary: 'fake', model_id: 'fake-text-1', region: 'local' },
  };
  const [p] = await h.db.sql<{ value: Record<string, Record<string, unknown>> }[]>`
    SELECT value FROM settings WHERE key = 'ai.providers'`;
  providers = { ...p!.value, fake: { enabled: true } };

  // A real (test) supplier sheet with a permission in force; Tatva's own source; the demo maker.
  const [sup] = await h.db.sql<{ id: string }[]>`
    INSERT INTO catalogue_suppliers (slug, name, status, verified_at)
    VALUES ('test-rr7-supplier', 'TEST FIXTURE rr7 supplier', 'active', now()) RETURNING id`;
  const [src] = await h.db.sql<{ id: string }[]>`
    INSERT INTO catalogue_sources (kind, name, supplier_id)
    VALUES ('supplier_sheet', 'TEST FIXTURE rr7 sheet', ${sup!.id}) RETURNING id`;
  const [perm] = await h.db.sql<{ id: string }[]>`
    INSERT INTO catalogue_source_permissions (source_id, granted_by_name, granted_on, evidence_ref,
      allow_display, allow_download, allow_transform, allow_commercial)
    VALUES (${src!.id}, 'TEST FIXTURE owner', '2026-01-01', 'TEST FIXTURE rr7 letter', true, false,
            false, true) RETURNING id`;
  const [own] = await h.db.sql<{ id: string }[]>`
    INSERT INTO catalogue_sources (kind, name) VALUES ('tatva_own', 'TEST FIXTURE rr7 own source')
    RETURNING id`;
  const [ownPerm] = await h.db.sql<{ id: string }[]>`
    INSERT INTO catalogue_source_permissions (source_id, granted_by_name, granted_on, evidence_ref,
      allow_display, allow_download, allow_transform, allow_commercial)
    VALUES (${own!.id}, 'TEST FIXTURE owner', '2026-01-01', 'TEST FIXTURE rr7 own letter', true,
            false, false, false) RETURNING id`;
  const [maker] = await h.db.sql<{ id: string }[]>`
    INSERT INTO catalogue_makers (slug, name) VALUES ('test-rr7-maker', 'TEST Rr7 Maker')
    RETURNING id`;
  const [demo] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM catalogue_makers WHERE slug = 'tatva-demo'`;
  const real = { maker: maker!.id, source: src!.id, permission: perm!.id };
  await product({
    ...real,
    key: 'test-rr7-style-bed',
    name: 'TEST Japandi bed',
    category: 'bed',
    styles: ['japandi'],
  });
  await product({
    ...real,
    key: 'test-rr7-teak-table',
    name: 'TEST Teak side table',
    category: 'side_table',
    materials: ['solid_wood'],
  });
  // Never "similar": nothing in common; Tatva's own source; the demo maker.
  await product({ ...real, key: 'test-rr7-plain-bed', name: 'TEST Plain bed', category: 'bed' });
  await product({
    maker: maker!.id,
    source: own!.id,
    permission: ownPerm!.id,
    key: 'test-rr7-own-bed',
    name: 'TEST Own source bed',
    category: 'bed',
    styles: ['japandi'],
  });
  if (demo)
    await product({
      maker: demo.id,
      source: src!.id,
      permission: perm!.id,
      key: 'test-rr7-demo-bed',
      name: 'TEST Demo bed',
      category: 'bed',
      styles: ['japandi'],
      provenance: 'demo_template',
    });
});

afterAll(async () => {
  await h?.close();
});

beforeEach(async () => {
  const rl = await h.valkey.keys('rl:*');
  if (rl.length) await h.valkey.del(...rl);
  await setting('features.ai', { enabled: true });
  await setting('features.plan_catalogue', { enabled: true });
  await setting('features.flags', { overrides: {} });
  await setting('ai.capabilities', {
    room_analysis: true,
    design_brief: false,
    room_redesign: true,
    moodboard: false,
    design_spec: true,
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

describe('RR-8 room options', () => {
  it('starts empty; the band and the facing survive a settings save and a generate, and the payload is unchanged', async () => {
    const p = await newProject(ho);
    expect(await options(ho.token, p.id)).toEqual({
      budget_band: null,
      wall_facing: null,
      vastu: null,
    });
    await setOptions(ho.token, p.id, { budget_band: 'mid', wall_facing: 'sw' });
    await api('patch', `/workspace/projects/${p.id}`, ho.token)
      .send({ settings: { room_type: 'bedroom_master', vastu: 'on', prompt: 'Calm' } })
      .expect(200);
    const after = await options(ho.token, p.id);
    expect(after.budget_band).toBe('mid');
    expect(after.wall_facing).toBe('sw');
    // The payload still parses strictly and its settings hold the draft only.
    const payload = await project(ho.token, p.id);
    expect(payload.settings.room_type).toBe('bedroom_master');
    expect(payload.settings.prompt).toBe('Calm');
    expect(JSON.stringify(payload.settings)).not.toMatch(/budget_band|wall_facing/);
    expect(payload.vastu?.lines.length).toBeGreaterThan(0);
    const run = WorkspaceRun.parse(
      (await generate(ho.token, p.id, { settings: payload.settings, concepts: 1 }).expect(202))
        .body,
    );
    expect((await options(ho.token, p.id)).wall_facing).toBe('sw');
    // No key on the request: the saved band is used, after the member's words.
    const controls = await controlsOf(run.run_id);
    expect(controls.prompt_text.startsWith('Calm Budget: mid range.')).toBe(true);
    const [redesign] = await h.db.sql<{ request: unknown }[]>`
      SELECT request FROM room_redesigns WHERE run_id = ${run.run_id}`;
    expect(JSON.stringify(redesign!.request)).not.toContain('Budget');
    expect(JSON.stringify((await project(ho.token, p.id)).settings)).not.toContain('Budget');
  });

  it('a band on the request wins and is saved; null asks for none; no amount is ever written', async () => {
    const p = await newProject(ho);
    const run = WorkspaceRun.parse(
      (
        await generate(ho.token, p.id, {
          settings: { prompt: 'Brighter' },
          concepts: 1,
          budget_band: 'premium',
        }).expect(202)
      ).body,
    );
    const words = (await controlsOf(run.run_id)).prompt_text;
    expect(words).toContain('Budget: premium.');
    expect(words).not.toMatch(/₹|Rs\.?\s?\d|rupee|price|lakh|—/i);
    expect((await options(ho.token, p.id)).budget_band).toBe('premium');
    await h.db.sql`UPDATE ai_runs SET status = 'cancelled' WHERE id = ${run.run_id}`;
    const none = WorkspaceRun.parse(
      (
        await generate(ho.token, p.id, {
          settings: { prompt: 'Brighter' },
          concepts: 1,
          budget_band: null,
        }).expect(202)
      ).body,
    );
    expect((await controlsOf(none.run_id)).prompt_text).toBe('Brighter');
    expect((await options(ho.token, p.id)).budget_band).toBeNull();
    // An older app's request has no key and is accepted unchanged.
    await h.db.sql`UPDATE ai_runs SET status = 'cancelled' WHERE id = ${none.run_id}`;
    await generate(ho.token, p.id, { settings: { prompt: 'Old app' }, concepts: 1 }).expect(202);
    await api('post', `/workspace/projects/${p.id}/generations`, ho.token)
      .send({ settings: {}, concepts: 1, budget_band: 'cheap' })
      .expect(400);
  });

  it('Vastu lines use the wall the member names, never the photo; Not sure asks; the note is always there', async () => {
    const p = await newProject(ho);
    await api('patch', `/workspace/projects/${p.id}`, ho.token)
      .send({ settings: { room_type: 'bedroom_guest', vastu: 'on' } })
      .expect(200);
    const unknown = (await options(ho.token, p.id)).vastu!;
    expect(unknown.facing).toBeNull();
    expect(unknown.note).toBe(VASTU_INTERPRETATIONS_NOTE);
    expect(unknown.lines.at(-1)).toContain('Say which way this wall faces');
    expect(unknown.lines.join(' ')).not.toMatch(/This wall faces/);

    const north = (await setOptions(ho.token, p.id, { wall_facing: 'n' })).vastu!;
    expect(north.facing).toBe('n');
    const text = north.lines.join('\n');
    expect(text).toContain('Windows and openings are preferred on the north and east');
    expect(text).toContain('This wall faces north, one of the directions it names.');
    expect(text).toContain('Heavy furniture and cupboards');
    expect(text).toContain('This wall faces north, not one of the directions it names.');
    // A bedroom gets the bed lines; the kitchen's hob line is not for this room.
    expect(text).toContain('head toward the north');
    expect(text).not.toContain('cook faces east');

    const ne = (await setOptions(ho.token, p.id, { wall_facing: 'ne' })).vastu!;
    expect(ne.lines.join('\n')).toContain(
      'Keep heavy furniture and storage out of the north-east. This wall faces north-east, the side it warns about.',
    );
    const unsure = (await setOptions(ho.token, p.id, { wall_facing: 'unsure' })).vastu!;
    expect(unsure.facing).toBe('unsure');
    expect(unsure.lines.at(-1)).toContain('Say which way this wall faces');
    const cleared = await setOptions(ho.token, p.id, { wall_facing: null });
    expect(cleared.wall_facing).toBeNull();
    for (const l of [...north.lines, ...ne.lines]) {
      expect(l.length).toBeLessThanOrEqual(240);
      expect(l).not.toContain('—');
    }
    // Vastu off: no guidance, the stored facing stays for later.
    await setOptions(ho.token, p.id, { wall_facing: 'e' });
    await api('patch', `/workspace/projects/${p.id}`, ho.token)
      .send({ settings: { room_type: 'bedroom_guest', vastu: 'off' } })
      .expect(200);
    const off = await options(ho.token, p.id);
    expect(off.vastu).toBeNull();
    expect(off.wall_facing).toBe('e');
  });

  it('400 on an empty or unknown body; 404 for another member', async () => {
    const p = await newProject(ho);
    await api('patch', `/workspace/projects/${p.id}/room-options`, ho.token).send({}).expect(400);
    await api('patch', `/workspace/projects/${p.id}/room-options`, ho.token)
      .send({ wall_facing: 'up' })
      .expect(400);
    await api('patch', `/workspace/projects/${p.id}/room-options`, ho.token)
      .send({ budget_band: 'mid', amount: 50000 })
      .expect(400);
    await api('get', `/workspace/projects/${p.id}/room-options`, other.token).expect(404);
    await api('patch', `/workspace/projects/${p.id}/room-options`, other.token)
      .send({ wall_facing: 'n' })
      .expect(404);
  });
});

describe('RR-7 similar products', () => {
  async function concept(direction: { style_slug: string | null; materials: string[] }) {
    const p = await newProject(ho);
    await api('patch', `/workspace/projects/${p.id}`, ho.token)
      .send({ settings: { room_type: 'bedroom_guest' } })
      .expect(200);
    const run = WorkspaceRun.parse(
      (
        await generate(ho.token, p.id, {
          settings: { room_type: 'bedroom_guest' },
          concepts: 1,
          regenerate: true,
        }).expect(202)
      ).body,
    );
    const [out] = await workerResult(ho.userId, p.id, run.run_id, [
      { label: 'Quiet Wood', ...direction },
    ]);
    return { projectId: p.id, outputId: out! };
  }
  const similar = async (c: { projectId: string; outputId: string }, token = ho.token) =>
    ConceptSimilarProducts.parse(
      (
        await api(
          'get',
          `/workspace/projects/${c.projectId}/concepts/${c.outputId}/products`,
          token,
        ).expect(200)
      ).body,
    );

  it('lists only real, approved products sharing the style or a material, labelled similar, with no price', async () => {
    const c = await concept({ style_slug: 'japandi', materials: ['teak', 'linen'] });
    const res = await similar(c);
    const names = res.products.map((x) => x.product.name);
    expect(names).toContain('TEST Japandi bed');
    expect(names).toContain('TEST Teak side table');
    expect(names).not.toContain('TEST Plain bed');
    expect(names).not.toContain('TEST Own source bed');
    expect(names).not.toContain('TEST Demo bed');
    expect(res.products.every((x) => x.label === 'similar')).toBe(true);
    expect(res.products.find((x) => x.product.name === 'TEST Japandi bed')!.reasons).toEqual([
      'style',
    ]);
    expect(res.products.find((x) => x.product.name === 'TEST Teak side table')!.reasons).toEqual([
      'material',
    ]);
    expect(res.price_display).toBe('not_shown');
    expect(JSON.stringify(res)).not.toMatch(/price_paise|mrp|₹|"price"/i);
  });

  it('is empty when nothing matches or product matching is off; 404 for another member or concept', async () => {
    const none = await concept({ style_slug: 'industrial', materials: ['concrete', 'velvet'] });
    expect((await similar(none)).products).toEqual([]);
    const c = await concept({ style_slug: 'japandi', materials: ['concrete', 'plaster'] });
    expect((await similar(c)).products.map((x) => x.product.name)).toEqual(['TEST Japandi bed']);
    await setting('features.flags', { overrides: { product_matching: false } });
    expect((await similar(c)).products).toEqual([]);
    await setting('features.flags', { overrides: {} });
    await api(
      'get',
      `/workspace/projects/${c.projectId}/concepts/${c.outputId}/products`,
      other.token,
    ).expect(404);
    await api(
      'get',
      `/workspace/projects/${c.projectId}/concepts/${randomUUID()}/products`,
      ho.token,
    ).expect(404);
  });

  it('AI-09 AC-3: of 60 fixtures, only approved, listed products with a permitted photo are shown', async () => {
    // Each way a product may fail the rule, and the one way it passes: 12 kinds, 5 of each.
    const KINDS = [
      'good',
      'in_review',
      'rejected',
      'retired',
      'maker_paused',
      'permission_revoked',
      'permission_expired',
      'permission_not_started',
      'display_not_allowed',
      'source_paused',
      'supplier_paused',
      'photo_permission_revoked',
    ] as const;
    const before = await h.db.sql<{ id: string }[]>`
      SELECT id FROM catalogue_products WHERE status = 'active'`;
    const others = before.map((r) => r.id);
    await h.db.sql`UPDATE catalogue_products SET status = 'retired'`;
    const c = await concept({ style_slug: 'japandi', materials: ['concrete', 'plaster'] });

    const rows = new Map<string, { maker: string; source: string; permission: string }>();
    const supplierOf = new Map<string, string>();
    for (const kind of KINDS) {
      const slug = `test-ac3-${kind.replaceAll('_', '-')}`;
      const [sup] = await h.db.sql<{ id: string }[]>`
        INSERT INTO catalogue_suppliers (slug, name, status, verified_at)
        VALUES (${slug}, ${`TEST FIXTURE ${kind}`}, 'active', now()) RETURNING id`;
      const [src] = await h.db.sql<{ id: string }[]>`
        INSERT INTO catalogue_sources (kind, name, supplier_id)
        VALUES ('supplier_sheet', ${`TEST FIXTURE ${kind} sheet`}, ${sup!.id}) RETURNING id`;
      const permission = async (over: { on?: string; ends?: string; display?: boolean }) =>
        (
          await h.db.sql<{ id: string }[]>`
            INSERT INTO catalogue_source_permissions (source_id, granted_by_name, granted_on,
              evidence_ref, allow_display, allow_download, allow_transform, allow_commercial,
              expires_on)
            VALUES (${src!.id}, 'TEST FIXTURE owner', ${over.on ?? '2026-01-01'},
              'TEST FIXTURE letter', ${over.display ?? true}, false, false, true,
              ${over.ends ?? null}) RETURNING id`
        )[0]!.id;
      const perm = await permission(
        kind === 'permission_expired'
          ? { ends: '2026-01-02' }
          : kind === 'permission_not_started'
            ? { on: '2099-01-01' }
            : { display: kind !== 'display_not_allowed' },
      );
      const [maker] = await h.db.sql<{ id: string }[]>`
        INSERT INTO catalogue_makers (slug, name) VALUES (${slug}, ${`TEST ${kind}`}) RETURNING id`;
      rows.set(kind, { maker: maker!.id, source: src!.id, permission: perm });
      supplierOf.set(kind, sup!.id);
    }

    const shown: string[] = [];
    const [spare] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_source_permissions (source_id, granted_by_name, granted_on, evidence_ref,
        allow_display, allow_download, allow_transform, allow_commercial)
      VALUES (${rows.get('photo_permission_revoked')!.source}, 'TEST FIXTURE other', '2026-01-01',
        'TEST FIXTURE second letter', true, false, false, true) RETURNING id`;
    await setting('features.flags', { overrides: { mvx_ai_shop_look: true } });
    for (let n = 0; n < 60; n++) {
      await h.valkey.flushdb();
      const kind = KINDS[n % KINDS.length]!;
      const at = rows.get(kind)!;
      const key = `test-ac3-fixture-${n}`;
      await product({
        ...at,
        permission: kind === 'photo_permission_revoked' ? spare!.id : at.permission,
        key,
        name: `TEST fixture ${n} ${kind}`,
        category: 'bed',
        styles: ['japandi'],
      });
      const id = productIds[key]!;
      await h.db.sql`UPDATE catalogue_products SET supplier_id = ${supplierOf.get(kind)!}
                      WHERE id = ${id}`;
      if (kind === 'in_review' || kind === 'rejected')
        await h.db.sql`UPDATE catalogue_products SET review_state = ${kind},
                          review_note = 'TEST FIXTURE note' WHERE id = ${id}`;
      if (kind === 'retired')
        await h.db.sql`UPDATE catalogue_products SET status = 'retired' WHERE id = ${id}`;
      // The states shared by a whole kind are set with its first fixture.
      if (n < KINDS.length) {
        if (kind === 'maker_paused')
          await h.db.sql`UPDATE catalogue_makers SET status = 'paused' WHERE id = ${at.maker}`;
        if (kind === 'source_paused')
          await h.db.sql`UPDATE catalogue_sources SET status = 'paused' WHERE id = ${at.source}`;
        if (kind === 'supplier_paused')
          await h.db.sql`UPDATE catalogue_suppliers SET status = 'paused'
                          WHERE id = ${supplierOf.get(kind)!}`;
        if (kind === 'permission_revoked')
          await h.db.sql`UPDATE catalogue_source_permissions
                            SET revoked_at = now(), revoked_reason = 'TEST FIXTURE'
                          WHERE id = ${at.permission}`;
      }
      if (n === KINDS.indexOf('photo_permission_revoked'))
        await h.db.sql`UPDATE catalogue_source_permissions
                          SET revoked_at = now(), revoked_reason = 'TEST FIXTURE'
                        WHERE id = ${spare!.id}`;

      const listed = (await similar(c)).products.map((x) => x.product.id);
      const look = ShopTheLook.parse(
        (
          await api(
            'get',
            `/workspace/projects/${c.projectId}/concepts/${c.outputId}/shop-the-look`,
            ho.token,
          ).expect(200)
        ).body,
      );
      const offered = look.items.flatMap((i) => i.products.map((p) => p.product.id));
      const expected = kind === 'good' ? [id] : [];
      expect(listed, `fixture ${n} ${kind}`).toEqual(expected);
      expect([...new Set(offered)], `fixture ${n} ${kind}`).toEqual(expected);
      shown.push(...listed);
      // One fixture on the shelf at a time, so the cap on matches cannot hide a bad one.
      await h.db.sql`UPDATE catalogue_products SET status = 'retired' WHERE id = ${id}`;
    }
    expect(shown).toHaveLength(5);
    await setting('features.flags', { overrides: {} });
    await h.db.sql`UPDATE catalogue_products SET status = 'active'
                    WHERE id = ANY(${others}::uuid[])`;
  }, 180_000);

  // AI-09: the same match, grouped by the items the concept names, on a new route behind a switch.
  it('AI-09 shop the look: items with similar products, no price, off by default, narrowed by category', async () => {
    const c = await concept({ style_slug: 'japandi', materials: ['teak', 'linen'] });
    const path = `/workspace/projects/${c.projectId}/concepts/${c.outputId}/shop-the-look`;
    await api('get', path, ho.token).expect(404);
    await setting('features.flags', { overrides: { mvx_ai_shop_look: true } });
    const res = ShopTheLook.parse((await api('get', path, ho.token).expect(200)).body);
    expect(res.matching).toBe('on');
    expect(res.price_display).toBe('not_shown');
    expect(res.items.length).toBeGreaterThan(0);
    expect(res.items.length).toBeLessThanOrEqual(6);
    const names = res.items.flatMap((i) => i.products.map((p) => p.product.name));
    expect(names).toContain('TEST Japandi bed');
    expect(names).not.toContain('TEST Own source bed');
    expect(names).not.toContain('TEST Demo bed');
    expect(res.items.every((i) => i.products.length <= 3)).toBe(true);
    expect(JSON.stringify(res)).not.toMatch(/price_paise|mrp|₹|"price"/i);
    const bed = res.items.find((i) =>
      i.products.some((p) => p.product.name === 'TEST Japandi bed'),
    )!;
    const one = ShopTheLook.parse(
      (await api('get', `${path}?category=${bed.category}`, ho.token).expect(200)).body,
    );
    expect(one.items.map((i) => i.category)).toEqual([bed.category]);
    await api('get', `${path}?category=not_a_category`, ho.token).expect(400);
    await api('get', path, other.token).expect(404);
    await setting('features.flags', {
      overrides: { mvx_ai_shop_look: true, product_matching: false },
    });
    expect(ShopTheLook.parse((await api('get', path, ho.token).expect(200)).body)).toMatchObject({
      matching: 'off',
      items: [],
    });
    await setting('features.flags', { overrides: {} });
  });

  // AI-09 (FR-10, AC-5) with AI-11: staff judge the suggestions. No member, project or picture link.
  it('AI-11 staff review of suggested products: Ops and super admin only, blind to the member, once each', async () => {
    const c = await concept({ style_slug: 'japandi', materials: ['teak', 'linen'] });
    await setting('features.flags', { overrides: { mvx_ai_shop_look: true } });
    const path = `/workspace/projects/${c.projectId}/concepts/${c.outputId}/shop-the-look`;
    await api('get', path, ho.token).expect(200);
    await setting('features.flags', { overrides: {} });
    // Only this concept's suggestions, so the counts below are this test's own.
    await h.db.sql`DELETE FROM concept_shop_views WHERE output_id <> ${c.outputId}`;
    const [count] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM concept_shop_views`;
    const shown = count!.n;
    expect(shown).toBeGreaterThan(1);

    const url = '/api/v1/admin/ai/match-reviews';
    const read = (cookie: string) => request(server()).get(url).set('Cookie', cookie);
    const send = (cookie: string, body: object) =>
      request(server()).post(url).set('Cookie', cookie).set('Origin', ADMIN_ORIGIN).send(body);
    const ops = await staffSession(h, 'ops-match@tatva.test', 'ops');
    const boss = await staffSession(h, 'boss-match@tatva.test', 'super_admin');
    const support = await staffSession(h, 'support-match@tatva.test', 'support');
    await read(support).expect(403);
    await request(server()).get(url).set(bearer(ho.token)).expect(401);

    const res = await read(ops).expect(200);
    const first = AdminMatchReviews.parse(res.body);
    expect(first).toMatchObject({
      left: shown,
      totals: { shown, reviewed: 0, ratings: 0, similar_rate: null },
    });
    expect(first.next!.output_id).toBe(c.outputId);
    expect(first.next!.concept).toEqual({ style: 'Japandi', materials: ['Teak', 'Linen'] });
    expect(JSON.stringify(res.body)).not.toContain(ho.userId);
    expect(JSON.stringify(res.body)).not.toContain(c.projectId);
    expect(JSON.stringify(res.body)).not.toMatch(/https?:|storage_key/);
    // The picture is approved, so Ops cannot open it and are not told its file; a super admin can.
    expect(first.next!.picture_file_id).toBeNull();
    const seen = AdminMatchReviews.parse((await read(boss).expect(200)).body);
    expect(seen.next!.picture_file_id).not.toBeNull();

    const body = {
      output_id: c.outputId,
      product_id: first.next!.product.id,
      similar: false,
    };
    await send(support, body).expect(403);
    await send(ops, { ...body, product_id: randomUUID() }).expect(404);
    await send(ops, body).expect(201);
    await send(ops, body).expect(409);
    const after = AdminMatchReviews.parse((await read(ops).expect(200)).body);
    expect(after.left).toBe(shown - 1);
    expect(after.next!.product.id).not.toBe(body.product_id);
    expect(after.totals).toMatchObject({
      reviewed: 1,
      raters: 1,
      ratings: 1,
      similar: 0,
      similar_rate: 0,
    });
    const [audit] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log
       WHERE action = 'ai.match_review' AND entity_id = ${c.outputId}::uuid`;
    expect(audit!.n).toBe(1);

    // So does a concept the member deleted on its own, with the answers about it.
    const gone0 = { next: null, left: 0, totals: { shown: 0, ratings: 0 }, by_reason: [] };
    const removed = (at: string | null) => h.db.sql`
      UPDATE ai_runs SET deleted_at = ${at}::timestamptz
       WHERE id = (SELECT run_id FROM ai_run_outputs WHERE id = ${c.outputId}::uuid)`;
    await removed('2026-12-27T00:00:00Z');
    expect(AdminMatchReviews.parse((await read(boss).expect(200)).body)).toMatchObject(gone0);
    await send(boss, body).expect(404);
    await removed(null);

    // A deleted project leaves the review at once.
    await h.db.sql`UPDATE design_projects SET deleted_at = now() WHERE id = ${c.projectId}`;
    const gone = AdminMatchReviews.parse((await read(boss).expect(200)).body);
    expect(gone).toMatchObject({ next: null, left: 0, totals: { shown: 0, ratings: 0 } });
    await send(boss, body).expect(404);
  });

  it('AI-09 keeps which products were shown, once each, and the notify choice per member', async () => {
    const c = await concept({ style_slug: 'japandi', materials: ['teak', 'linen'] });
    const path = `/workspace/projects/${c.projectId}/concepts/${c.outputId}/shop-the-look`;
    await api('get', '/workspace/shop-preferences', ho.token).expect(404);
    await setting('features.flags', { overrides: { mvx_ai_shop_look: true } });
    const res = ShopTheLook.parse((await api('get', path, ho.token).expect(200)).body);
    await api('get', path, ho.token).expect(200);
    const shown = res.items.flatMap((i) => i.products.map((p) => p.product.id));
    const rows = await h.db.sql<{ product_id: string; reasons: string[]; project_id: string }[]>`
      SELECT product_id, reasons, project_id FROM concept_shop_views WHERE output_id = ${c.outputId}`;
    expect(rows.map((r) => r.product_id).sort()).toEqual([...new Set(shown)].sort());
    expect(rows.every((r) => r.reasons.length > 0 && r.project_id === c.projectId)).toBe(true);

    const prefs = '/workspace/shop-preferences';
    expect((await api('get', prefs, ho.token).expect(200)).body).toEqual({
      notify_when_listed: false,
    });
    await api('put', prefs, ho.token).send({ notify_when_listed: 'yes' }).expect(400);
    await api('put', prefs, ho.token).send({ notify_when_listed: true }).expect(200);
    expect((await api('get', prefs, ho.token).expect(200)).body).toEqual({
      notify_when_listed: true,
    });
    expect((await api('get', prefs, other.token).expect(200)).body).toEqual({
      notify_when_listed: false,
    });
    await setting('features.flags', { overrides: {} });
  });
});
