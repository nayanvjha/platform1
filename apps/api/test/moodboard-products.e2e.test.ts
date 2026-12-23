import { randomUUID } from 'node:crypto';
import {
  ErrorEnvelope,
  HomeProjectDetail,
  MoodboardProductList,
  SIZE_LABEL_CONFIRMED,
  SIZE_LABEL_SAMPLE,
  SIZE_LABELS,
  type SizeProvenance,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * MB-06 (`mvx_moodboard_products`): the products on a moodboard resolved against the catalogue, with
 * the size label by provenance, a retired product kept and flagged, no price anywhere, and a size
 * variant change that must belong to the product. Off is 404 FEATURE_OFF; a stranger is 404.
 */
let h: Harness;
let owner: { token: string; userId: string };
let stranger: { token: string; userId: string };
let doc: string;
let maker: string;
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const list = (token: string) =>
  request(server()).get(`/api/v1/canvas/documents/${doc}/products`).set(bearer(token));

async function product(slug: string, status = 'active') {
  const [p] = await h.db.sql<{ id: string }[]>`
    INSERT INTO catalogue_products (maker_id, slug, name, category, status, materials, colours)
    VALUES (${maker}, ${slug}, ${'Sofa ' + slug}, 'sofa', ${status}, ${['solid_wood']}, ${['walnut']})
    RETURNING id`;
  const variant = async (code: string, prov: SizeProvenance) => {
    const [v] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_variants (product_id, code, label, width_mm, depth_mm, height_mm,
                                      front_access, size_provenance, size_evidence_ref)
      VALUES (${p!.id}, ${code}, ${'TEST FIXTURE ' + code}, 2000, 900, 800, 'none', ${prov},
              ${prov === 'demo_template' ? null : 'TEST FIXTURE spec sheet'})
      RETURNING id`;
    return v!.id;
  };
  return { id: p!.id, variant };
}
async function place(props: Record<string, unknown>) {
  const id = randomUUID();
  await h.db.sql`
    INSERT INTO canvas_elements (id, document_id, type, z, x, y, w, h, rotation, props, locked,
      field_versions, created_by)
    VALUES (${id}, ${doc}, 'product', 1, 10, 20, 240, 320, 0, ${JSON.stringify(props)}::jsonb,
      false, '{}'::jsonb, ${owner.userId})`;
  return id;
}
const version = async () =>
  (
    await h.db.sql<{ version: number }[]>`SELECT version FROM canvas_documents WHERE id = ${doc}`
  )[0]!.version;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  const make = memberFactory(h, '97594');
  owner = await make('Ishita Rao', 'homeowner');
  stranger = await make('Varun Shah', 'homeowner');
  for (const f of [
    'plan_studio',
    'project_spine',
    'canvas_web',
    'canvas_phone',
    'mvx_moodboard_products',
  ])
    await setFlag(`features.${f}`, true);
  ({ id: maker } = (
    await h.db.sql<{ id: string }[]>`
    INSERT INTO catalogue_makers (slug, name) VALUES ('mb06-test-maker', 'TEST FIXTURE Maker')
    RETURNING id`
  )[0]!);
  const projectId = HomeProjectDetail.parse(
    (
      await request(server())
        .post('/api/v1/home-projects')
        .set(bearer(owner.token))
        .send({ name: 'Our flat' })
        .expect(201)
    ).body,
  ).id;
  doc = (
    await request(server())
      .post('/api/v1/canvas/documents')
      .set(bearer(owner.token))
      .set('Idempotency-Key', randomUUID())
      .send({ title: 'Living room', home_project_id: projectId })
      .expect(201)
  ).body.id as string;
});
afterAll(async () => {
  await h?.close();
});

describe('products on a moodboard', () => {
  it('labels the size by provenance, flags a retired product, and never sends a price', async () => {
    const sample = await product('sample');
    await sample.variant('a', 'demo_template');
    const confirmed = await product('confirmed');
    await confirmed.variant('a', 'manufacturer_confirmed');
    const stated = await product('stated');
    await stated.variant('a', 'supplier_stated');
    const e5 = await place({ product_id: stated.id, name: 'Sofa stated' });
    const gone = await product('gone', 'retired');
    await gone.variant('a', 'demo_template');
    const e1 = await place({ product_id: sample.id, name: 'Sofa sample' });
    const e2 = await place({
      product_id: confirmed.id,
      name: 'Sofa confirmed',
      room: 'Living room',
    });
    const e3 = await place({ product_id: gone.id, name: 'Sofa gone' });
    const e4 = await place({ product_id: randomUUID(), name: 'Vanished sofa' });
    const res = await list(owner.token).expect(200);
    const body = MoodboardProductList.parse(res.body);
    const by = (e: string) => body.items.find((i) => i.element_id === e)!;
    expect(by(e1).size_label).toBe(SIZE_LABEL_SAMPLE);
    expect(by(e2).size_label).toBe(SIZE_LABEL_CONFIRMED);
    // A supplier's own figure is neither a sample nor the maker's word (D-EC-0402).
    expect(by(e5).size_provenance).toBe('supplier_stated');
    expect(by(e5).size_label).toBe(SIZE_LABELS.supplier_stated);
    expect(by(e2).room).toBe('Living room');
    expect(by(e2).materials).toEqual(['solid_wood']);
    expect(by(e3).status).toBe('retired');
    expect(by(e4).status).toBe('removed');
    expect(body.items).toHaveLength(5);
    expect(JSON.stringify(res.body)).not.toMatch(/price_(minor|inr)|₹|\$|"price":/);
  });

  it('a stranger gets 404, and off is 404 FEATURE_OFF', async () => {
    await list(stranger.token).expect(404);
    await setFlag('features.mvx_moodboard_products', false);
    try {
      expect(codeOf((await list(owner.token).expect(404)).body)).toBe('FEATURE_OFF');
    } finally {
      await setFlag('features.mvx_moodboard_products', true);
    }
  });
});

describe('a size variant change', () => {
  const change = (token: string, el: string, variant_id: string, base_version: number) =>
    request(server())
      .post(`/api/v1/canvas/documents/${doc}/elements/${el}/variant`)
      .set(bearer(token))
      .send({ variant_id, base_version });

  it('applies one change for a variant of the same product and refuses another product, a stranger and a swatch', async () => {
    const p = await product('chair');
    const small = await p.variant('s', 'demo_template');
    const large = await p.variant('l', 'manufacturer_confirmed');
    const other = await product('table');
    const foreign = await other.variant('t', 'demo_template');
    const el = await place({ product_id: p.id, name: 'Sofa chair' });
    const res = await change(owner.token, el, large, await version()).expect(200);
    expect(res.body.version).toBeGreaterThan(1);
    const shown = MoodboardProductList.parse((await list(owner.token).expect(200)).body).items.find(
      (i) => i.element_id === el,
    )!;
    expect(shown.variant_id).toBe(large);
    expect(shown.size_label).toBe(SIZE_LABEL_CONFIRMED);
    await change(owner.token, el, foreign, await version()).expect(400);
    await change(stranger.token, el, small, await version()).expect(404);
    await change(owner.token, randomUUID(), small, await version()).expect(404);
  });
});
