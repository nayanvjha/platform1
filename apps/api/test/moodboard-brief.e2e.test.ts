import { randomUUID } from 'node:crypto';
import { CanvasDocument, CanvasDocumentFull, HomeProjectDetail } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * MB-02 (`mvx_moodboard_brief`): a new moodboard with a starting brief gets its label and swatch row
 * from the server; with the switch off the brief is ignored; an unknown look is refused. Seed 252's
 * starter templates are drafts, so no member sees them until staff publish.
 */
const STARTERS = [
  'Living room, warm Japandi',
  'Living room, Contemporary Indian',
  'Master bedroom, quiet Scandinavian',
  'Kids room, bright and playful',
  'Modular kitchen, Minimal',
  'Pooja corner, Traditional Indian',
  'Balcony garden, Biophilic',
  'Dining room, Mid-century',
  'Study and home office, Industrial',
  'Bathroom, spa calm',
  'Foyer, Art Deco welcome',
  'Whole home, Transitional',
];
let h: Harness;
let owner: { token: string; userId: string };
let projectId: string;
const server = () => h.app.getHttpServer();
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const make = (body: object) =>
  request(server())
    .post('/api/v1/canvas/documents')
    .set(bearer(owner.token))
    .set('Idempotency-Key', randomUUID())
    .send({ title: 'Untitled moodboard', home_project_id: projectId, ...body });
const elements = async (id: string) =>
  CanvasDocumentFull.parse(
    (
      await request(server())
        .get(`/api/v1/canvas/documents/${id}`)
        .set(bearer(owner.token))
        .expect(200)
    ).body,
  ).elements;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  owner = await memberFactory(h, '97592')('Kavya Menon', 'homeowner');
  for (const f of [
    'plan_studio',
    'project_spine',
    'canvas_web',
    'canvas_phone',
    'mvx_moodboard_entry',
  ])
    await setFlag(`features.${f}`, true);
  projectId = HomeProjectDetail.parse(
    (
      await request(server())
        .post('/api/v1/home-projects')
        .set(bearer(owner.token))
        .send({ name: 'Our flat' })
        .expect(201)
    ).body,
  ).id;
});
afterAll(async () => {
  await h?.close();
});

describe('starting brief', () => {
  it('writes the label and the style swatches', async () => {
    await setFlag('features.mvx_moodboard_brief', true);
    const d = CanvasDocument.parse(
      (await make({ brief: { room: 'living', style: 'japandi' } }).expect(201)).body,
    );
    const els = await elements(d.id);
    expect(els.find((e) => e.type === 'text')!.props.text).toBe('Living room, Japandi');
    expect(els.filter((e) => e.type === 'swatch').length).toBeGreaterThanOrEqual(3);
    expect(els.every((e) => !e.locked)).toBe(true);
  });

  it('uses the chosen colour story', async () => {
    const d = CanvasDocument.parse(
      (await make({ brief: { palette: ['#7d5d2e', '#6f7358'] } }).expect(201)).body,
    );
    const els = await elements(d.id);
    expect(els.map((e) => e.props.hex)).toEqual(['#7d5d2e', '#6f7358']);
  });

  it('ignores the brief with the switch off, and refuses an unknown look', async () => {
    await setFlag('features.mvx_moodboard_brief', false);
    const d = CanvasDocument.parse(
      (await make({ brief: { room: 'living', style: 'japandi' } }).expect(201)).body,
    );
    expect(await elements(d.id)).toEqual([]);
    await make({ brief: { style: 'vaporwave' } }).expect(400);
  });

  it('the 12 starter templates are drafts by the library author, over 10 rooms, with no pictures', async () => {
    const rows = await h.db.sql<
      { id: string; status: string; rooms: string[]; styles: string[] }[]
    >`
      SELECT t.document_id AS id, t.status, t.room_types::text[] AS rooms, t.style_slugs AS styles
        FROM canvas_templates t JOIN canvas_documents d ON d.id = t.document_id
       WHERE d.owner_user_id = '7a7e11b0-0000-4000-8000-000000000001' AND d.title = ANY(${STARTERS})`;
    expect(rows).toHaveLength(12);
    expect(rows.every((r) => r.status === 'draft')).toBe(true);
    expect(new Set(rows.flatMap((r) => r.rooms)).size).toBeGreaterThanOrEqual(10);
    expect(new Set(rows.flatMap((r) => r.styles)).size).toBeGreaterThanOrEqual(6);
    const [pics] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM canvas_elements
       WHERE file_id IS NOT NULL AND document_id = ANY(${rows.map((r) => r.id)}::uuid[])`;
    expect(pics!.n).toBe(0);
  });
});
