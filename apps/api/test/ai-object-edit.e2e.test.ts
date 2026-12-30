import { createHash, randomUUID } from 'node:crypto';
import { ErrorEnvelope, RoomPhotoSet, WorkspaceProject } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * AI-05 (`mvx_ai_object_edit`): the preview flag, the lock rule, the twenty edits in a row, and the
 * objects of any picture of the project. Runs stay queued: no model is called.
 */

let h: Harness;
let ho: { token: string; userId: string };
let other: { token: string; userId: string };
let routes: Record<string, Record<string, unknown>>;
let providers: Record<string, Record<string, unknown>>;
let aiNotice: string;

const server = () => h.app.getHttpServer();
const err = (body: unknown) => ErrorEnvelope.parse(body).error;
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const api = (method: 'get' | 'post', path: string, token: string) => {
  const agent = request(server());
  return agent[method](`/api/v1${path}`).set(bearer(token)).set('Idempotency-Key', randomUUID());
};
const nonce = () => randomUUID().replace(/-/g, '');

async function file(
  owner: string,
  purpose = 'ai_input',
  size = { width: 1200, height: 900 },
  mime = 'image/jpeg',
) {
  const id = randomUUID();
  const key = `files/${id}/display.jpg`;
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                       variants, variants_meta, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
    VALUES (${id}, ${owner}, ${purpose}::file_purpose, 'private', ${key}, ${mime}, 2048, ${size.width}, ${size.height},
            ${createHash('sha256').update(id).digest('hex')},
            ${JSON.stringify({ original: key, display: key, thumb: key })}::jsonb,
            ${JSON.stringify({ display: { w: size.width, h: size.height } })}::jsonb,
            'clean', 'pending', true, now(), ${purpose === 'ai_output' ? 'ai_output' : 'user_upload'})`;
  return id;
}

/** A workspace project with its photo as version 1 (current). */
async function project(m: { token: string; userId: string }) {
  const photo = await file(m.userId);
  const set = RoomPhotoSet.parse(
    (
      await api('post', '/rooms/photo-sets', m.token)
        .send({ file_ids: [photo] })
        .expect(201)
    ).body,
  );
  const p = WorkspaceProject.parse(
    (
      await api('post', '/workspace/projects', m.token)
        .send({ source_photo_set_id: set.id })
        .expect(201)
    ).body,
  );
  const [v] = await h.db.sql<{ id: string }[]>`
    INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
    VALUES (${p.id}, ${m.userId}, 1, 'original', ${photo}, ${photo}, false) RETURNING id`;
  await h.db
    .sql`UPDATE design_projects SET current_redesign_version_id = ${v!.id} WHERE id = ${p.id}`;
  return { id: p.id, versionId: v!.id };
}

const BOX = { kind: 'box', x: 0.2, y: 0.2, w: 0.4, h: 0.4, mode: 'paint' };
const editBody = (versionId: string, over: Record<string, unknown> = {}) => ({
  base_version_id: versionId,
  kind: 'colour',
  instruction: 'make the sofa deep olive',
  selection: BOX,
  nonce: nonce(),
  ...over,
});
const postEdit = (token: string, projectId: string, body: Record<string, unknown>) =>
  api('post', `/workspace/projects/${projectId}/edits`, token).send(body);

async function consent(token: string) {
  const res = await api('post', '/me/consents', token).send({
    action: 'given',
    consents: [{ notice_id: aiNotice, purposes: ['ai_processing'] }],
  });
  if (res.status >= 300) throw new Error(`consent ${res.status}`);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 6 });
  const member = memberFactory(h, '98773');
  ho = await member('Kavya Rao', 'homeowner');
  other = await member('Rohan Das', 'homeowner');
  const [n] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM legal_notices WHERE kind = 'ai_processing'`;
  aiNotice = n!.id;
  await setting('features.ai', { enabled: true });
  for (const m of [ho, other]) await consent(m.token);
  const [r] = await h.db.sql<{ value: Record<string, Record<string, unknown>> }[]>`
    SELECT value FROM settings WHERE key = 'ai.routes'`;
  routes = {
    ...r!.value,
    room_redesign: { primary: 'fake', model_id: 'fake-image-1', region: 'local' },
    room_edit: { primary: 'fake', model_id: 'fake-image-1', region: 'local' },
    room_segment: { primary: 'fake', model_id: 'fake-seg-1', region: 'local' },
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
  // The editor needs Discard's route, so its switch is on with it.
  await setting('features.mvx_ai_save_share', { enabled: true });
  await setting('features.mvx_ai_object_edit', { enabled: true });
  await setting('ai.capabilities', {
    room_analysis: true,
    room_redesign: true,
    room_edit: true,
    room_segment: true,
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

const reason = (body: unknown) => (err(body).details as { reason?: string }).reason;
const GRID = (from: number, to: number) => {
  // One band of columns, full height, on a 96 by 72 grid: empty, then filled, row by row.
  const runs: number[] = [];
  let carry = from;
  for (let row = 0; row < 72; row += 1) {
    runs.push(carry, to - from);
    carry = 96 - to + from;
  }
  runs.push(96 - to);
  return { cols: 96, rows: 72, runs };
};
/** The objects found on a version, as a finished `room_segment` run keeps them. */
async function objects(
  projectId: string,
  versionId: string,
  labels: Record<string, [number, number]>,
) {
  const res = await api('post', `/workspace/projects/${projectId}/segments`, ho.token)
    .send({ version_id: versionId, labels: Object.keys(labels) })
    .expect(202);
  const segments = await Promise.all(
    Object.entries(labels).map(async ([label, [a, b]]) => ({
      label,
      file_id: await file(ho.userId, 'ai_mask'),
      score: 0.9,
      bounds: { x0: a / 96, y0: 0, x1: b / 96, y1: 1 },
      hit_grid: GRID(a, b),
    })),
  );
  await h.db.sql`
    UPDATE ai_runs SET status = 'done', output = ${JSON.stringify({ segments })}::jsonb
     WHERE id = ${res.body.run_id as string}`;
  return res.body.run_id as string;
}
const lock = (projectId: string, versionId: string, elements: string[]) =>
  h.db.sql`
    UPDATE design_projects SET workspace_settings = coalesce(workspace_settings, '{}'::jsonb) || ${JSON.stringify(
      {
        element_locks: {
          source_version_id: versionId,
          locks: elements.map((element) => ({ element, source_version_id: versionId })),
          updated_at: new Date().toISOString(),
        },
      },
    )}::jsonb WHERE id = ${projectId}`;
/** A version made from another one, as an edit or a branch leaves it. */
async function child(projectId: string, source: string, kind: 'ai_edit' | 'copy') {
  const f = await file(ho.userId, 'ai_output');
  const [v] = await h.db.sql<{ id: string }[]>`
    INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai, source_version_id)
    SELECT ${projectId}, ${ho.userId}, max(number) + 1, ${kind}, ${f}, ${f}, true, ${source}
      FROM redesign_versions WHERE project_id = ${projectId} RETURNING id`;
  return v!.id;
}

describe('AI-05 a preview', () => {
  it('is kept on the run while the switch is on, and does not exist while it is off', async () => {
    const p = await project(ho);
    const res = await postEdit(ho.token, p.id, editBody(p.versionId, { preview: true })).expect(
      202,
    );
    const [run] = await h.db.sql<{ params: Record<string, unknown> }[]>`
      SELECT params FROM ai_runs WHERE id = ${res.body.run_id as string}`;
    expect(run!.params).toMatchObject({ preview: true });
    await h.db.sql`UPDATE ai_runs SET status = 'done' WHERE id = ${res.body.run_id as string}`;
    await setting('features.mvx_ai_object_edit', { enabled: false });
    await postEdit(ho.token, p.id, editBody(p.versionId, { preview: true })).expect(404);
    await postEdit(ho.token, p.id, editBody(p.versionId)).expect(202);
  });
  it("is refused on somebody else's design", async () => {
    const p = await project(ho);
    await postEdit(other.token, p.id, editBody(p.versionId, { preview: true })).expect(404);
  });
});

describe('AI-05 a locked part (FR-5)', () => {
  it('cannot be tapped, named or marked over, on its picture or one made from it', async () => {
    const p = await project(ho);
    const made = await child(p.id, p.versionId, 'ai_edit');
    await lock(p.id, p.versionId, ['rug']);
    for (const version of [p.versionId, made]) {
      const run = await objects(p.id, version, { rug: [0, 48], sofa: [48, 96] });
      const tapped = (label: string) =>
        editBody(version, { selection: { kind: 'segment', segment_run_id: run, label } });
      for (const body of [
        tapped('rug'),
        editBody(version, { selection: undefined, instruction: 'make the rug blue' }),
        editBody(version, { selection: { ...BOX, x: 0, w: 0.3 } }),
      ]) {
        const res = await postEdit(ho.token, p.id, body).expect(409);
        expect(reason(res.body)).toBe('locked_part');
      }
      const ok = await postEdit(ho.token, p.id, tapped('sofa')).expect(202);
      await h.db.sql`UPDATE ai_runs SET status = 'done' WHERE id = ${ok.body.run_id as string}`;
    }
    const rows = await h.db.sql`SELECT id FROM workspace_edits WHERE project_id = ${p.id}`;
    expect(rows).toHaveLength(2);
  });
  it('is no rule while the switch is off, nor for a picture it was not locked on', async () => {
    const p = await project(ho);
    const run = await objects(p.id, p.versionId, { rug: [0, 48] });
    const body = editBody(p.versionId, {
      selection: { kind: 'segment', segment_run_id: run, label: 'rug' },
    });
    const elsewhere = await child(p.id, p.versionId, 'ai_edit');
    await lock(p.id, elsewhere, ['rug']);
    const a = await postEdit(ho.token, p.id, body).expect(202);
    await h.db.sql`UPDATE ai_runs SET status = 'done' WHERE id = ${a.body.run_id as string}`;
    await lock(p.id, p.versionId, ['rug']);
    await setting('features.mvx_ai_object_edit', { enabled: false });
    await postEdit(ho.token, p.id, { ...body, nonce: nonce() }).expect(202);
  });
});

describe('AI-05 a locked part, after an edit and over the whole picture (FR-5)', () => {
  const WHOLE = { ...BOX, x: 0, y: 0, w: 1, h: 1 };
  it('stays locked on a picture made from the one whose objects were found', async () => {
    const p = await project(ho);
    await objects(p.id, p.versionId, { rug: [0, 48], sofa: [48, 96] });
    await lock(p.id, p.versionId, ['rug']);
    const once = await child(p.id, p.versionId, 'ai_edit');
    const twice = await child(p.id, once, 'ai_edit');
    const over = editBody(twice, { selection: { ...BOX, x: 0, w: 0.3 }, preview: true });
    const res = await postEdit(ho.token, p.id, over).expect(409);
    expect(reason(res.body)).toBe('locked_part');
    const beside = editBody(twice, { selection: { ...BOX, x: 0.6, w: 0.2 }, preview: true });
    await postEdit(ho.token, p.id, beside).expect(202);
  });

  it('protects a religious item found on the picture it was made from', async () => {
    await setting('features.flags', { overrides: { mvx_ai_looks: true, mvx_ai_surfaces: true } });
    const p = await project(ho);
    await objects(p.id, p.versionId, { idol: [0, 48] });
    const made = await child(p.id, p.versionId, 'ai_edit');
    const res = await postEdit(
      ho.token,
      p.id,
      editBody(made, { selection: { ...BOX, x: 0, w: 0.3 } }),
    ).expect(400);
    expect(JSON.stringify(res.body)).toContain('sacred_object');
  });

  it('refuses the whole picture unless it is the light, only with locks and the switch on', async () => {
    const p = await project(ho);
    const all = (over: object = {}) => editBody(p.versionId, { selection: WHOLE, ...over });
    const finish = async (body: object) => {
      const ok = await postEdit(ho.token, p.id, body as never).expect(202);
      await h.db.sql`UPDATE ai_runs SET status = 'done' WHERE id = ${ok.body.run_id as string}`;
    };
    await finish(all());
    await lock(p.id, p.versionId, ['rug']);
    const res = await postEdit(ho.token, p.id, all()).expect(409);
    expect(reason(res.body)).toBe('locked_whole');
    await finish(all({ kind: 'lighting' }));
    await setting('features.mvx_ai_object_edit', { enabled: false });
    await finish(all());
  });
});

describe('AI-05 the light, while the lighting is locked (FR-5)', () => {
  it('refuses a change of light of any size, only with that lock and the switch on', async () => {
    const p = await project(ho);
    const made = await child(p.id, p.versionId, 'ai_edit');
    const light = (over: object = {}) =>
      editBody(made, { kind: 'lighting', instruction: 'warm evening light', ...over });
    const finish = async (body: Record<string, unknown>) => {
      const ok = await postEdit(ho.token, p.id, body).expect(202);
      await h.db.sql`UPDATE ai_runs SET status = 'done' WHERE id = ${ok.body.run_id as string}`;
    };
    await lock(p.id, p.versionId, ['lighting']);
    const sizes = [{}, { selection: undefined }, { selection: { ...BOX, x: 0, y: 0, w: 1, h: 1 } }];
    for (const over of sizes) {
      const res = await postEdit(ho.token, p.id, light(over)).expect(409);
      expect(reason(res.body)).toBe('locked_light');
    }
    const rows = await h.db.sql`SELECT id FROM workspace_edits WHERE project_id = ${p.id}`;
    expect(rows).toHaveLength(0);
    // The lock is on the light: a marked colour change passes, and so does the light under another lock.
    await finish(editBody(made));
    await lock(p.id, p.versionId, ['rug']);
    await finish(light());
    await lock(p.id, p.versionId, ['lighting']);
    await setting('features.mvx_ai_object_edit', { enabled: false });
    await finish(light());
  });
});

describe('AI-05 twenty edits in a row (FR-6)', () => {
  it('refuses the twenty-first and starts again from a new version', async () => {
    const p = await project(ho);
    let last = p.versionId;
    for (let i = 0; i < 19; i += 1) last = await child(p.id, last, 'ai_edit');
    const ok = await postEdit(ho.token, p.id, editBody(last, { preview: true })).expect(202);
    await h.db.sql`UPDATE ai_runs SET status = 'done' WHERE id = ${ok.body.run_id as string}`;
    last = await child(p.id, last, 'ai_edit');
    const full = await postEdit(ho.token, p.id, editBody(last, { preview: true })).expect(409);
    expect(reason(full.body)).toBe('edit_chain_full');
    const branch = await child(p.id, last, 'copy');
    await postEdit(ho.token, p.id, editBody(branch, { preview: true })).expect(202);
  });
});

describe('AI-05 objects of any picture', () => {
  it('are those of the picture asked about last, and only the current one with the switch off', async () => {
    const p = await project(ho);
    const made = await child(p.id, p.versionId, 'ai_edit');
    const shown = async () =>
      WorkspaceProject.parse(
        (await api('get', `/workspace/projects/${p.id}`, ho.token).expect(200)).body,
      ).segments;
    await objects(p.id, p.versionId, { rug: [0, 48] });
    await objects(p.id, made, { rug: [0, 48] });
    expect(await shown()).toMatchObject({ state: 'ready', version_id: made });
    // Asked again: the answer kept for the first picture, with no second run.
    const again = await api('post', `/workspace/projects/${p.id}/segments`, ho.token)
      .send({ version_id: p.versionId, labels: ['rug'] })
      .expect(202);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(await shown()).toMatchObject({ state: 'ready', version_id: p.versionId });
    await h.db.sql`UPDATE ai_runs SET params = params - 'asked_at' WHERE user_id = ${ho.userId}`;
    await setting('features.mvx_ai_object_edit', { enabled: false });
    expect(await shown()).toMatchObject({ state: 'ready', version_id: p.versionId });
  });
});
