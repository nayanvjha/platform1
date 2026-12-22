import { randomUUID } from 'node:crypto';
import { ErrorEnvelope, HomeProjectDetail, MoodboardPalette } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * MB-05 (`mvx_moodboard_palette`): up to five colours of one picture on a moodboard, from its stored
 * measured colours, merged under delta E 8 and named after a colour family; editors only; a swatch or
 * a missing element is 404; off is 404 FEATURE_OFF. Nothing is written.
 */
let h: Harness;
let owner: { token: string; userId: string };
let stranger: { token: string; userId: string };
let doc: string;
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const ask = (token: string, el: string) =>
  request(server())
    .post(`/api/v1/canvas/documents/${doc}/elements/${el}/palette`)
    .set(bearer(token))
    .send({});

async function picture(colours: { hex: string; weight: number }[]) {
  const f = randomUUID();
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height,
      sha256, scan_status, moderation_status, exif_stripped, upload_completed_at, variants)
    VALUES (${f}, ${owner.userId}, 'canvas_asset', 'private', ${`files/${f}/x.jpg`}, 'image/jpeg', 10, 1200, 900,
      ${'c'.repeat(64)}, 'clean', 'pending', true, now(),
      ${JSON.stringify({ thumb: `files/${f}/thumb.jpg`, display: `files/${f}/display.jpg` })}::jsonb)`;
  await h.db.sql`
    INSERT INTO file_features (file_id, dominant_colours)
    VALUES (${f}, ${JSON.stringify(colours.map((c) => ({ ...c, role: 'dominant' })))}::jsonb)`;
  return place('image', { file_id: f }, f);
}
async function place(type: string, props: Record<string, unknown>, fileId: string | null = null) {
  const id = randomUUID();
  await h.db.sql`
    INSERT INTO canvas_elements (id, document_id, type, z, x, y, w, h, rotation, props, file_id, locked,
      field_versions, created_by)
    VALUES (${id}, ${doc}, ${type}, 1, 10, 20, 100, 100, 0, ${JSON.stringify(props)}::jsonb, ${fileId},
      false, '{}'::jsonb, ${owner.userId})`;
  return id;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  const make = memberFactory(h, '97593');
  owner = await make('Ishita Rao', 'homeowner');
  stranger = await make('Varun Shah', 'homeowner');
  for (const f of [
    'plan_studio',
    'project_spine',
    'canvas_web',
    'canvas_phone',
    'mvx_moodboard_palette',
  ])
    await setFlag(`features.${f}`, true);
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

describe('palette from a photo', () => {
  it('answers up to five colours, heaviest first, near ones merged, each with a family', async () => {
    const el = await picture([
      { hex: '#7d5d2e', weight: 0.4 },
      { hex: '#7e5e2f', weight: 0.1 },
      { hex: '#f0ead6', weight: 0.3 },
      { hex: '#1e1d1a', weight: 0.2 },
    ]);
    const before = await h.db
      .sql`SELECT count(*)::int AS n FROM canvas_elements WHERE document_id = ${doc}`;
    const p = MoodboardPalette.parse((await ask(owner.token, el).expect(200)).body);
    expect(p.from).toBe('stored');
    expect(p.colours.map((c) => c.hex)).toEqual(['#7d5d2e', '#f0ead6', '#1e1d1a']);
    expect(p.colours[0]!.weight).toBeCloseTo(0.5, 2);
    expect(p.colours.every((c) => c.family.length > 0)).toBe(true);
    const after = await h.db
      .sql`SELECT count(*)::int AS n FROM canvas_elements WHERE document_id = ${doc}`;
    expect(after).toEqual(before);
  });

  it('a swatch, an unknown element and a stranger answer 404', async () => {
    const sw = await place('swatch', { name: 'Sand', hex: '#eae4d8' });
    expect(codeOf((await ask(owner.token, sw).expect(404)).body)).toBe('NOT_FOUND');
    await ask(owner.token, randomUUID()).expect(404);
    const el = await picture([{ hex: '#7d5d2e', weight: 1 }]);
    await ask(stranger.token, el).expect(404);
  });

  it('off answers 404 FEATURE_OFF', async () => {
    const el = await picture([{ hex: '#7d5d2e', weight: 1 }]);
    await setFlag('features.mvx_moodboard_palette', false);
    try {
      expect(codeOf((await ask(owner.token, el).expect(404)).body)).toBe('FEATURE_OFF');
    } finally {
      await setFlag('features.mvx_moodboard_palette', true);
    }
  });
});
