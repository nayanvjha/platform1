import { createHash, randomUUID } from 'node:crypto';
import { ErrorEnvelope, RoomPhotoSet, WorkspaceProject } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * AHS-P06.5 acceptance 2: a Drive-library or rights-held asset can never be attached as a reference
 * picture (and so never reach a collage, a furniture swap or a material swap). The member path takes
 * only the member's own clean `ai_reference` upload; library and design assets, another member's
 * picture and a room photo answer 404 and write nothing. Same harness as workspace-references.
 */

let h: Harness;
let ho: { token: string; userId: string };
let other: { token: string; userId: string };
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
  purpose:
    'ai_input' | 'ai_reference' | 'ai_output' | 'library_asset' | 'design_asset' = 'ai_reference',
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

const add = (token: string, projectId: string, fileId: string, role = 'style') =>
  api('post', `/workspace/projects/${projectId}/references`, token).send({ file_id: fileId, role });

async function aiConsent(token: string) {
  const res = await api('post', '/me/consents', token).send({
    action: 'given',
    consents: [{ notice_id: aiNotice, purposes: ['ai_processing'] }],
  });
  if (res.status >= 300) throw new Error(`consent ${res.status}`);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 7 });
  const member = memberFactory(h, '98775');
  ho = await member('Meera Iyer', 'homeowner');
  other = await member('Arjun Nair', 'homeowner');
  const [n] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM legal_notices WHERE kind = 'ai_processing'`;
  aiNotice = n!.id;
  await setting('features.ai', { enabled: true });
  for (const m of [ho, other]) await aiConsent(m.token);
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

afterAll(async () => {
  await h?.close();
});

beforeEach(async () => {
  const rl = await h.valkey.keys('rl:*');
  if (rl.length) await h.valkey.del(...rl);
  await setting('features.ai', { enabled: true });
  await setting('features.flags', { overrides: {} });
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

describe('reference attach refuses held assets (AHS-P06.5)', () => {
  it("a library asset, a design asset, a room photo or another member's picture is 404 and writes nothing", async () => {
    const p = await newProject(ho);
    for (const purpose of ['library_asset', 'design_asset', 'ai_input'] as const) {
      const f = await file(ho.userId, purpose);
      const res = await add(ho.token, p.id, f, 'furniture').expect(404);
      expect(code(res.body).code).toBe('NOT_FOUND');
    }
    await add(ho.token, p.id, await file(other.userId), 'furniture').expect(404);
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM workspace_references WHERE project_id = ${p.id}`;
    expect(Number(n!.n)).toBe(0);
    // The member's own upload is the only way in.
    await add(ho.token, p.id, await file(ho.userId), 'furniture').expect(201);
  });
});
