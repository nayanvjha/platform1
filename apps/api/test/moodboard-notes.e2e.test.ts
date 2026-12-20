import { randomUUID } from 'node:crypto';
import { ErrorEnvelope, HomeProjectDetail, MoodboardNotesSummary } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * MB-07 (`mvx_moodboard_notes`): sticky notes and open comment threads as lines in reading order;
 * a resolved thread and a hidden or deleted note are left out; a stranger is 404; off is
 * 404 FEATURE_OFF. Nothing is written.
 */
let h: Harness;
let owner: { token: string; userId: string };
let stranger: { token: string; userId: string };
let doc: string;
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const ask = (token: string) =>
  request(server()).get(`/api/v1/canvas/documents/${doc}/notes-summary`).set(bearer(token));

async function place(
  type: string,
  x: number,
  y: number,
  props: Record<string, unknown>,
  extra = '',
) {
  const id = randomUUID();
  await h.db.sql`
    INSERT INTO canvas_elements (id, document_id, type, z, x, y, w, h, rotation, props, locked,
      field_versions, created_by, hidden, deleted_at)
    VALUES (${id}, ${doc}, ${type}, 1, ${x}, ${y}, 100, 100, 0, ${JSON.stringify(props)}::jsonb,
      false, '{}'::jsonb, ${owner.userId}, ${extra === 'hidden'},
      ${extra === 'deleted' ? new Date().toISOString() : null})`;
  return id;
}
async function thread(
  element: string | null,
  x: number,
  y: number,
  body: string,
  resolved = false,
) {
  const [t] = await h.db.sql<{ id: string }[]>`
    INSERT INTO canvas_threads (document_id, made_on_version, anchor_kind, element_id, x, y, created_by, resolved_at)
    VALUES (${doc}, 1, ${element ? 'element' : 'point'}, ${element}, ${x}, ${y}, ${owner.userId},
            ${resolved ? new Date().toISOString() : null})
    RETURNING id`;
  await h.db.sql`
    INSERT INTO canvas_comments (thread_id, author_user_id, body) VALUES (${t!.id}, ${owner.userId}, ${body})`;
  return t!.id;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  const make = memberFactory(h, '97595');
  owner = await make('Ishita Rao', 'homeowner');
  stranger = await make('Varun Shah', 'homeowner');
  for (const f of [
    'plan_studio',
    'project_spine',
    'canvas_web',
    'canvas_comments',
    'mvx_moodboard_notes',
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

describe('notes for the professional', () => {
  it('lists notes and open comments in reading order and leaves out the rest', async () => {
    await place('sticky', 300, 10, { text: 'Warm light\nonly' });
    const sofa = await place('product', 10, 500, { name: 'Linen sofa' });
    await thread(sofa, 0, 0, 'Can this come in grey?');
    await thread(null, 50, 200, 'Wall on the left is damp');
    await thread(sofa, 0, 0, 'Resolved one', true);
    await place('sticky', 0, 0, { text: 'Hidden note' }, 'hidden');
    await place('sticky', 0, 0, { text: 'Deleted note' }, 'deleted');
    const before = await h.db
      .sql`SELECT count(*)::int AS n FROM canvas_elements WHERE document_id = ${doc}`;
    const body = MoodboardNotesSummary.parse((await ask(owner.token).expect(200)).body);
    expect(body.lines.map((l) => l.line)).toEqual([
      'Note: Warm light only',
      'Moodboard: Wall on the left is damp',
      'Linen sofa: Can this come in grey?',
    ]);
    expect(body.lines.map((l) => l.kind)).toEqual(['note', 'comment', 'comment']);
    expect(
      await h.db.sql`SELECT count(*)::int AS n FROM canvas_elements WHERE document_id = ${doc}`,
    ).toEqual(before);
  });

  it('a stranger gets 404 and off is 404 FEATURE_OFF', async () => {
    await ask(stranger.token).expect(404);
    await setFlag('features.mvx_moodboard_notes', false);
    try {
      expect(codeOf((await ask(owner.token).expect(404)).body)).toBe('FEATURE_OFF');
    } finally {
      await setFlag('features.mvx_moodboard_notes', true);
    }
  });
});
