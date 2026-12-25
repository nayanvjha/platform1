import { randomUUID } from 'node:crypto';
import {
  CanvasDocument,
  CanvasShareCreated,
  CanvasShareState,
  ErrorEnvelope,
  HomeProjectDetail,
  SharedCanvas,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * MB-09 (`mvx_moodboard_share`): what a link shows and what it never shows. Private notes, comments,
 * people, empty template places and (unless the owner says so) the owner's own photos stay behind,
 * on the page and on the file route; a stopped or expired link gives nothing at all; the Tatva AI
 * mark cannot be taken off. The Share sheet's read tells only the owner about links.
 */
let h: Harness;
let owner: { token: string; userId: string };
let stranger: { token: string; userId: string };
let doc: string;
const NOTE = 'Do not tell the builder our budget';
const COMMENT = 'Ravi, call my mother first';
const files: Record<'own' | 'ai' | 'idea', string> = { own: '', ai: '', idea: '' };
const els: Record<string, string> = {};

const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const setFlag = (key: string, enabled: boolean) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify({ enabled })}::jsonb WHERE key = ${key}`;
const get = (path: string, token?: string) => {
  const r = request(server()).get(`/api/v1${path}`);
  return token ? r.set(bearer(token)) : r;
};
const post = (path: string, body: object, token = owner.token) =>
  request(server())
    .post(`/api/v1${path}`)
    .set({ ...bearer(token), 'Idempotency-Key': randomUUID() })
    .send(body);
const link = async (body: object) =>
  CanvasShareCreated.parse((await post(`/canvas/documents/${doc}/shares`, body).expect(201)).body);
const open = async (token: string) =>
  SharedCanvas.parse((await get(`/shared/canvas/${token}`).expect(200)).body);
const state = async (token = owner.token) =>
  CanvasShareState.parse(
    (await get(`/canvas/documents/${doc}/share-state`, token).expect(200)).body,
  );

async function file(ai = false): Promise<string> {
  const f = randomUUID();
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind, variants)
    VALUES (${f}, ${owner.userId}, ${ai ? 'ai_output' : 'canvas_asset'}::file_purpose, 'private', ${`files/${f}/x.jpg`}, 'image/jpeg', 10, 1200, 900, ${'b'.repeat(64)}, 'clean', 'pending', true, now(),
            ${ai ? 'ai_output' : 'user_upload'}, ${JSON.stringify({ display: `files/${f}/display.jpg`, thumb: `files/${f}/thumb.jpg` })}::jsonb)`;
  return f;
}
async function place(type: string, props: Record<string, unknown>, parent: string | null = null) {
  const id = randomUUID();
  await h.db.sql`
    INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, rotation, props, file_id,
      locked, field_versions, created_by)
    VALUES (${id}, ${doc}, ${parent}, ${type}, 1, 10, 20, 240, 320, 0, ${JSON.stringify(props)}::jsonb,
      ${(props.file_id as string | undefined) ?? null}, false, '{}'::jsonb, ${owner.userId})`;
  return id;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  const make = memberFactory(h, '97896');
  owner = await make('Asha Rao', 'homeowner');
  stranger = await make('Neha Jain', 'homeowner');
  await h.valkey.flushdb();
  for (const f of [
    'plan_studio',
    'project_spine',
    'canvas_web',
    'canvas_export',
    'canvas_comments',
    'canvas_sharing',
    'mvx_moodboard_share',
  ])
    await setFlag(`features.${f}`, true);
  const project = HomeProjectDetail.parse(
    (await post('/home-projects', { name: 'Our flat' }).expect(201)).body,
  ).id;
  doc = CanvasDocument.parse(
    (
      await post('/canvas/documents', { title: 'Living room', home_project_id: project }).expect(
        201,
      )
    ).body,
  ).id;
  files.own = await file();
  files.idea = await file();
  files.ai = await file(true);
  els.page = await place('frame', { name: 'Page' });
  els.own = await place('image', {
    file_id: files.own,
    source: { kind: 'upload', id: files.own },
  });
  els.idea = await place('image', {
    file_id: files.idea,
    credit: 'TEST Maker',
    credit_locked: true,
  });
  els.ai = await place('image', { file_id: files.ai, made_with_ai: true });
  els.note = await place('sticky', { text: NOTE }, els.page);
  els.empty = await place('frame', { slot: { kind_hint: 'image', order: 0 } }, els.page);
  await post(`/canvas/documents/${doc}/threads`, {
    anchor: { kind: 'point', x: 1, y: 1 },
    body: COMMENT,
  }).expect(201);
});
afterAll(async () => {
  await h?.close();
});

describe('a shared moodboard (MB-09)', () => {
  it('a view link shows no note, comment, person, empty place or own photo', async () => {
    const l = await link({ role: 'viewer', expires_in_days: 7 });
    const res = await get(`/shared/canvas/${l.token}`).expect(200);
    const s = SharedCanvas.parse(res.body);
    expect(s.elements.map((e) => e.id).sort()).toEqual([els.page, els.idea, els.ai].sort());
    expect(s.threads).toBeNull();
    const raw = JSON.stringify(res.body);
    for (const secret of [NOTE, COMMENT, 'Asha', owner.userId, files.own])
      expect(raw).not.toContain(secret);
    await get(`/shared/canvas/${l.token}/files/${files.own}`).expect(404);
    await get(`/shared/canvas/${l.token}/files/${files.idea}`).expect(302);
  });

  it('own photos go only when the owner says so, and never the notes', async () => {
    const l = await link({ role: 'viewer', include_photos: true });
    const ids = (await open(l.token)).elements.map((e) => e.id);
    expect(ids).toContain(els.own);
    expect(ids).not.toContain(els.note);
    await get(`/shared/canvas/${l.token}/files/${files.own}`).expect(302);
    // A link that leaves photos out keeps doing so while the switch is off.
    const without = await link({ role: 'viewer' });
    await setFlag('features.mvx_moodboard_share', false);
    expect((await open(without.token)).elements.map((e) => e.id)).not.toContain(els.own);
    await get(`/shared/canvas/${without.token}/files/${files.own}`).expect(404);
    await setFlag('features.mvx_moodboard_share', true);
  });

  it.each([1, 2, 3])(
    'a revoked link answers 404 within 5 s, run %i of 3 (MB-09 AC-5)',
    async () => {
      const l = await link({ role: 'viewer' });
      await open(l.token);
      const asked = Date.now();
      await request(server())
        .delete(`/api/v1/canvas/shares/${l.id}`)
        .set(bearer(owner.token))
        .expect(204);
      const res = await get(`/shared/canvas/${l.token}`).expect(404);
      expect(codeOf(res.body)).toBe('CANVAS_SHARE_REVOKED');
      expect(Date.now() - asked).toBeLessThan(5_000);
    },
  );

  it('a stopped link and an expired link give nothing, on the page and on its files (AC-5)', async () => {
    for (const end of ['stop', 'expire'] as const) {
      const l = await link({ role: 'commenter' });
      await open(l.token);
      if (end === 'stop')
        await request(server())
          .delete(`/api/v1/canvas/shares/${l.id}`)
          .set(bearer(owner.token))
          .expect(204);
      else
        await h.db
          .sql`UPDATE canvas_shares SET created_at = now() - interval '2 days', expires_at = now() - interval '1 second' WHERE id = ${l.id}`;
      const page = await get(`/shared/canvas/${l.token}`).expect(404);
      expect(codeOf(page.body)).toBe('CANVAS_SHARE_REVOKED');
      expect(JSON.stringify(page.body)).not.toContain('Living room');
      const f = await get(`/shared/canvas/${l.token}/files/${files.idea}`).expect(404);
      expect(f.headers.location).toBeUndefined();
      await post(
        `/shared/canvas/${l.token}/threads`,
        { anchor: { kind: 'point', x: 0, y: 0 }, body: 'Hello' },
        stranger.token,
      ).expect(404);
      expect((await state()).links.map((x) => x.id)).not.toContain(l.id);
    }
  });

  it('a Tatva AI picture keeps its mark: an edit cannot clear it, and the file speaks for it', async () => {
    const at = await h.db.sql<{ version: number }[]>`
      SELECT version FROM canvas_documents WHERE id = ${doc}`;
    const clear = (props: object) =>
      post(`/canvas/documents/${doc}/ops`, {
        base_version: at[0]!.version,
        ops: [{ op: 'update', id: els.ai, fields: { props } }],
      });
    await clear({ file_id: files.ai }).expect(400);
    await clear({ file_id: files.ai, made_with_ai: false }).expect(400);
    await h.db.sql`UPDATE canvas_elements SET props = props - 'made_with_ai' WHERE id = ${els.ai!}`;
    const l = await link({ role: 'viewer' });
    const shown = (await open(l.token)).elements.find((e) => e.id === els.ai);
    expect(shown?.props.made_with_ai).toBe(true);
    await h.db
      .sql`UPDATE canvas_elements SET props = props || '{"made_with_ai":true}' WHERE id = ${els.ai!}`;
  });

  it('the share state tells the owner everything and a stranger nothing', async () => {
    const s = await state();
    expect(s).toMatchObject({ role: 'owner', can_link: true, can_export: true, own_photos: 1 });
    expect(s.links.length).toBeGreaterThan(0);
    expect(JSON.stringify(s)).not.toMatch(/token/);
    await get(`/canvas/documents/${doc}/share-state`, stranger.token).expect(404);
    await setFlag('features.mvx_moodboard_share', false);
    const off = await get(`/canvas/documents/${doc}/share-state`, owner.token).expect(404);
    expect(codeOf(off.body)).toBe('FEATURE_OFF');
    await setFlag('features.mvx_moodboard_share', true);
  });

  it('ten exports an hour, then a wait in words', async () => {
    const [{ n }] = (await h.db.sql`
      SELECT count(*)::int AS n FROM canvas_exports WHERE requested_by = ${owner.userId}`) as unknown as [
      { n: number },
    ];
    for (let i = n; i < 10; i++)
      await h.db.sql`
        INSERT INTO canvas_exports (document_id, requested_by, format, scope, scale, doc_version, status, finished_at)
        VALUES (${doc}, ${owner.userId}, 'png', '{"kind":"board"}'::jsonb, 1, 1, 'failed', now())`;
    const res = await post(`/canvas/documents/${doc}/exports`, {
      format: 'png',
      scope: { kind: 'board' },
    }).expect(429);
    expect(codeOf(res.body)).toBe('RATE_LIMITED');
    await h.db.sql`DELETE FROM canvas_exports WHERE requested_by = ${owner.userId}`;
    await post(`/canvas/documents/${doc}/exports`, {
      format: 'png',
      scope: { kind: 'board' },
      footer: true,
    }).expect(202);
    const [row] = await h.db.sql<{ scope: Record<string, unknown> }[]>`
      SELECT scope FROM canvas_exports WHERE requested_by = ${owner.userId}`;
    expect(row!.scope.outside).toBe(true);
  });
});
