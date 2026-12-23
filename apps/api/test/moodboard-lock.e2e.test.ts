import { randomUUID } from 'node:crypto';
import { CanvasOpResult, ErrorEnvelope, HomeProjectDetail } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * MB-04 (`mvx_moodboard_editing`): a locked item stays where it is, whoever sends the op. The refusal
 * is the version conflict every installed app already understands, with the item as it is.
 */
let h: Harness;
let owner: { token: string; userId: string };
let doc: string;
let item: string;
const server = () => h.app.getHttpServer();
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const send = async (ops: object[]) => {
  const [d] = await h.db.sql<{ version: number }[]>`
    SELECT version FROM canvas_documents WHERE id = ${doc}`;
  return request(server())
    .post(`/api/v1/canvas/documents/${doc}/ops`)
    .set(bearer(owner.token))
    .send({ base_version: d!.version, ops });
};
const update = (fields: object) => ({ op: 'update', id: item, fields });
const at = async () =>
  (
    await h.db.sql<{ x: number; locked: boolean; gone: boolean }[]>`
      SELECT x, locked, deleted_at IS NOT NULL AS gone FROM canvas_elements WHERE id = ${item}`
  )[0]!;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  owner = await memberFactory(h, '97596')('Ishita Rao', 'homeowner');
  for (const f of [
    'plan_studio',
    'project_spine',
    'canvas_web',
    'canvas_phone',
    'mvx_moodboard_editing',
  ])
    await setFlag(`features.${f}`, true);
  const project = HomeProjectDetail.parse(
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
      .send({ title: 'Living room', home_project_id: project })
      .expect(201)
  ).body.id as string;
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await setFlag('features.mvx_moodboard_editing', true);
  item = randomUUID();
  await h.db.sql`
    INSERT INTO canvas_elements (id, document_id, type, z, x, y, w, h, rotation, props, locked,
      field_versions, created_by)
    VALUES (${item}, ${doc}, 'shape', 1, 10, 10, 100, 100, 0, '{"shape":"rectangle"}'::jsonb, true,
      '{}'::jsonb, ${owner.userId})`;
});

describe('a locked item', () => {
  it.each([{ x: 50 }, { w: 300, h: 300 }, { rotation: 45 }])(
    'is not moved, resized or turned: %o',
    async (fields) => {
      const r = await send([update(fields)]);
      expect(r.status).toBe(409);
      const { code, details } = ErrorEnvelope.parse(r.body).error;
      expect(code).toBe('CANVAS_VERSION_CONFLICT');
      expect(details).toMatchObject({
        reason: 'locked',
        element_id: item,
        conflicts: Object.keys(fields).map((field) => ({ id: item, field })),
        elements: [{ id: item, x: 10, locked: true }],
      });
      expect(await at()).toMatchObject({ x: 10, locked: true });
    },
  );

  it('refuses the whole batch, so nothing is half saved', async () => {
    const other = randomUUID();
    const make = {
      op: 'create',
      element: {
        id: other,
        type: 'sticky',
        parent_id: null,
        z: 2,
        x: 0,
        y: 0,
        w: 10,
        h: 10,
        rotation: 0,
        locked: false,
        props: { text: 'Hello' },
      },
    };
    expect((await send([make, update({ x: 99 })])).status).toBe(409);
    const rows = await h.db.sql`SELECT 1 FROM canvas_elements WHERE id = ${other}`;
    expect(rows).toHaveLength(0);
  });

  it('moves once it is unlocked, in the same op, or earlier in the same batch', async () => {
    const r = await send([update({ locked: false }), update({ x: 60 })]);
    expect(CanvasOpResult.parse(r.body).elements[0]).toMatchObject({ x: 60, locked: false });
    expect((await send([update({ locked: true })])).status).toBe(200);
    expect((await send([update({ locked: false, x: 70 })])).status).toBe(200);
    expect(await at()).toMatchObject({ x: 70, locked: false });
  });

  it('is locked for the ops after the one that locks it', async () => {
    await send([update({ locked: false })]);
    expect((await send([update({ locked: true }), update({ x: 80 })])).status).toBe(409);
    expect((await send([update({ x: 80 }), update({ locked: true })])).status).toBe(200);
    expect(await at()).toMatchObject({ x: 80, locked: true });
  });

  it('may be sent to the front, reworded, or put back where it already is', async () => {
    const r = await send([
      { op: 'reorder', id: item, z: 9 },
      update({ x: 10, props: { shape: 'ellipse' } }),
    ]);
    expect(r.status).toBe(200);
  });

  it('with the switch off, answers as it always did', async () => {
    await setFlag('features.mvx_moodboard_editing', false);
    expect((await send([update({ x: 50 })])).status).toBe(200);
    expect(await at()).toMatchObject({ x: 50 });
  });
});
