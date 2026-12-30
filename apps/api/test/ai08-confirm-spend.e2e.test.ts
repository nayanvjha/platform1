import { createHash, randomUUID } from 'node:crypto';
import {
  CreateTurnResponse,
  ErrorEnvelope,
  RoomPhotoSet,
  TurnDecisionResponse,
  WorkspaceProject,
  WorkspaceTurn,
  isTurnProposal,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * AI-08 (founder, 21 Dec 2026): confirm before spend. A turn sent with `hold_spend` that plans a
 * new picture or an edit queues nothing; only `.../confirm` queues it, once. Same harness as
 * `workspace-turns.e2e.test.ts` (fake planner, image runs stay queued, no worker).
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
const api = (method: 'get' | 'post' | 'patch', path: string, token: string) =>
  (method === 'get'
    ? request(server()).get(`/api/v1${path}`)
    : method === 'patch'
      ? request(server()).patch(`/api/v1${path}`)
      : request(server()).post(`/api/v1${path}`)
  )
    .set(bearer(token))
    .set('Idempotency-Key', randomUUID());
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
            'clean', 'pending', true, now(), 'user_upload')`;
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

const GRID = { cols: 96, rows: 72, runs: [96 * 50, 96 * 22] };

/** A done tap-to-select run on the version with a floor and a sofa. */
async function segmented(m: { token: string }, p: { id: string; versionId: string }) {
  const seg = await api('post', `/workspace/projects/${p.id}/segments`, m.token)
    .send({ version_id: p.versionId, labels: ['floor', 'sofa'] })
    .expect(202);
  const item = (label: string) => ({
    label,
    file_id: randomUUID(),
    score: 0.9,
    bounds: { x0: 0, y0: 0.69, x1: 1, y1: 1 },
    hit_grid: GRID,
  });
  await h.db.sql`UPDATE ai_runs SET status = 'done', output = ${JSON.stringify({
    segments: [item('floor'), item('sofa')],
  })}::jsonb WHERE id = ${seg.body.run_id}`;
  return seg.body.run_id as string;
}

const turn = (m: { token: string }, projectId: string, body: Record<string, unknown>) =>
  api('post', `/workspace/projects/${projectId}/turns`, m.token).send(body);
const say = (versionId: string | null, text: string, over: Record<string, unknown> = {}) => ({
  text,
  version_id: versionId,
  nonce: nonce(),
  ...over,
});

async function consent(token: string) {
  const res = await api('post', '/me/consents', token).send({
    action: 'given',
    consents: [{ notice_id: aiNotice, purposes: ['ai_processing'] }],
  });
  if (res.status >= 300) throw new Error(`consent ${res.status}`);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  const member = memberFactory(h, '98774');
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
    design_turn: { primary: 'fake', model_id: 'fake-text-1', region: 'local' },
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
    room_redesign: true,
    room_edit: true,
    room_segment: true,
    design_turn: true,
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

/** Image runs (the paid steps) this member has, of any status. */
const imageRuns = async (userId: string) =>
  (
    await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM ai_runs
       WHERE user_id = ${userId} AND capability IN ('room_redesign', 'room_edit')`
  )[0]!.n;
const held = (versionId: string, text: string) => say(versionId, text, { hold_spend: true });
const confirm = (projectId: string, turnId: string, n = nonce(), token = ho.token) =>
  api('post', `/workspace/projects/${projectId}/turns/${turnId}/confirm`, token).send({ nonce: n });
const cancel = (projectId: string, turnId: string, token = ho.token) =>
  api('post', `/workspace/projects/${projectId}/turns/${turnId}/cancel`, token).send({});

describe('AI-08: hold_spend makes a proposal, confirm queues it once', () => {
  it('a held restyle queues nothing and reads as a proposal; confirm queues one generation', async () => {
    const p = await project(ho);
    const before = await imageRuns(ho.userId);
    const a = CreateTurnResponse.parse(
      (await turn(ho, p.id, held(p.versionId, 'make it Japandi with more plants')).expect(200))
        .body,
    ).assistant_turn;
    expect(a).toMatchObject({ status: 'planned', action: { kind: 'none' } });
    expect(a.intent?.kind).toBe('generate');
    expect(a.planned_changes!.length).toBeGreaterThan(0);
    expect(isTurnProposal(a)).toBe(true);
    expect(await imageRuns(ho.userId)).toBe(before);

    const done = TurnDecisionResponse.parse(
      (await confirm(p.id, a.id).expect(200)).body,
    ).assistant_turn;
    expect(done).toMatchObject({ id: a.id, status: 'queued', action: { kind: 'generation' } });
    expect(isTurnProposal(done)).toBe(false);
    const [run] = await h.db.sql<{ capability: string; status: string }[]>`
      SELECT capability::text AS capability, status::text AS status FROM ai_runs WHERE id = ${done.action!.run_id!}`;
    expect(run).toEqual({ capability: 'room_redesign', status: 'queued' });
    expect(await imageRuns(ho.userId)).toBe(before + 1);
  });

  it('a held edit queues nothing; confirm makes one edit on the version it was planned on', async () => {
    const p = await project(ho);
    await segmented(ho, p);
    const before = await imageRuns(ho.userId);
    const a = CreateTurnResponse.parse(
      (await turn(ho, p.id, held(p.versionId, 'change the floor to light oak')).expect(200)).body,
    ).assistant_turn;
    expect(a).toMatchObject({
      status: 'planned',
      intent: { kind: 'edit' },
      action: { kind: 'none' },
    });
    expect(await h.db.sql`SELECT id FROM workspace_edits WHERE project_id = ${p.id}`).toHaveLength(
      0,
    );
    const done = TurnDecisionResponse.parse(
      (await confirm(p.id, a.id).expect(200)).body,
    ).assistant_turn;
    expect(done).toMatchObject({ status: 'queued', action: { kind: 'edit' } });
    const [edit] = await h.db.sql<{ base_version_id: string; selection: { label: string } }[]>`
      SELECT base_version_id, selection FROM workspace_edits WHERE id = ${done.action!.edit_id!}`;
    expect(edit).toMatchObject({ base_version_id: p.versionId, selection: { label: 'floor' } });
    expect(await imageRuns(ho.userId)).toBe(before + 1);
  });

  it('a double press, a retry with a new nonce and two presses at once all queue one run', async () => {
    const p = await project(ho);
    const a = CreateTurnResponse.parse(
      (await turn(ho, p.id, held(p.versionId, 'make it Japandi with more plants')).expect(200))
        .body,
    ).assistant_turn;
    const before = await imageRuns(ho.userId);
    const [x, y] = await Promise.all([confirm(p.id, a.id), confirm(p.id, a.id)]);
    expect([x.status, y.status]).toEqual([200, 200]);
    const again = await confirm(p.id, a.id).expect(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    const ids = [x, y, again].map(
      (r) => TurnDecisionResponse.parse(r.body).assistant_turn.action?.run_id,
    );
    expect(await imageRuns(ho.userId)).toBe(before + 1);
    expect(new Set(ids.filter(Boolean)).size).toBe(1);
  });

  it('the same change asked for again after it failed is a new run, not the old failure', async () => {
    const p = await project(ho);
    const ask = async () => {
      const a = CreateTurnResponse.parse(
        (await turn(ho, p.id, held(p.versionId, 'make it Japandi with more plants')).expect(200))
          .body,
      ).assistant_turn;
      const made = TurnDecisionResponse.parse(
        (await confirm(p.id, a.id).expect(200)).body,
      ).assistant_turn;
      return made.action!.run_id!;
    };
    const first = await ask();
    await h.db.sql`UPDATE ai_runs SET status = 'failed' WHERE id = ${first}`;
    const second = await ask();
    expect(second).not.toBe(first);
    const [run] = await h.db.sql<{ status: string; again: boolean | null }[]>`
      SELECT status::text AS status, (params->>'regenerate')::boolean AS again
        FROM ai_runs WHERE id = ${second}`;
    // Asked for in words: never "a look not shown before", which would change the style.
    expect(run).toEqual({ status: 'queued', again: null });
  });

  it('Not now declines it: nothing runs, a later confirm is 409 and queues nothing', async () => {
    const p = await project(ho);
    const a = CreateTurnResponse.parse(
      (await turn(ho, p.id, held(p.versionId, 'make it Japandi with more plants')).expect(200))
        .body,
    ).assistant_turn;
    const before = await imageRuns(ho.userId);
    const off = TurnDecisionResponse.parse(
      (await cancel(p.id, a.id).expect(200)).body,
    ).assistant_turn;
    expect(off).toMatchObject({
      status: 'blocked',
      action: { kind: 'none', failure_code: 'not_now' },
    });
    await cancel(p.id, a.id).expect(200);
    expect(err((await confirm(p.id, a.id).expect(409)).body).code).toBe('INVALID_STATE');
    expect(await imageRuns(ho.userId)).toBe(before);
  });

  it('a new message replaces a waiting proposal, so it can never run late', async () => {
    const p = await project(ho);
    const first = CreateTurnResponse.parse(
      (await turn(ho, p.id, held(p.versionId, 'make it Japandi with more plants')).expect(200))
        .body,
    ).assistant_turn;
    await turn(ho, p.id, held(p.versionId, 'make it Japandi with more lamps')).expect(200);
    const before = await imageRuns(ho.userId);
    await confirm(p.id, first.id).expect(409);
    expect(await imageRuns(ho.userId)).toBe(before);
    const payload = WorkspaceProject.parse(
      (await api('get', `/workspace/projects/${p.id}`, ho.token).expect(200)).body,
    );
    const old = payload.turns.find((t) => t.id === first.id)!;
    expect(old).toMatchObject({ status: 'blocked', action: { failure_code: 'replaced' } });
  });

  it('a refused confirm (limit reached) leaves the proposal waiting and queues nothing', async () => {
    const p = await project(ho);
    const a = CreateTurnResponse.parse(
      (await turn(ho, p.id, held(p.versionId, 'make it Japandi with more plants')).expect(200))
        .body,
    ).assistant_turn;
    await setting('ai.limits', { room_redesign: { count: 0, period_days: 30, warn_at: 0 } });
    const before = await imageRuns(ho.userId);
    const res = await confirm(p.id, a.id);
    expect(res.status).toBe(429);
    expect(await imageRuns(ho.userId)).toBe(before);
    const payload = WorkspaceProject.parse(
      (await api('get', `/workspace/projects/${p.id}`, ho.token).expect(200)).body,
    );
    expect(isTurnProposal(payload.turns.find((t) => t.id === a.id)!)).toBe(true);
  });

  it('is 404 for another member and for a turn that is not a proposal', async () => {
    const p = await project(ho);
    const a = CreateTurnResponse.parse(
      (await turn(ho, p.id, held(p.versionId, 'make it Japandi with more plants')).expect(200))
        .body,
    ).assistant_turn;
    await confirm(p.id, a.id, nonce(), other.token).expect(404);
    await cancel(p.id, a.id, other.token).expect(404);
    const q = CreateTurnResponse.parse(
      (await turn(ho, p.id, held(p.versionId, 'why did you pick this floor?')).expect(200)).body,
    ).assistant_turn;
    expect(isTurnProposal(q)).toBe(false);
    await confirm(p.id, q.id).expect(404);
  });

  it('an older app (no hold_spend) still queues at once, as before', async () => {
    const p = await project(ho);
    const before = await imageRuns(ho.userId);
    const a = CreateTurnResponse.parse(
      (await turn(ho, p.id, say(p.versionId, 'make it Japandi with more plants')).expect(200)).body,
    ).assistant_turn;
    expect(a).toMatchObject({ status: 'queued', action: { kind: 'generation' } });
    expect(await imageRuns(ho.userId)).toBe(before + 1);
  });

  it('an older app reads a proposal with its own strict schemas (no stored-only key leaks)', async () => {
    const p = await project(ho);
    const a = await turn(ho, p.id, held(p.versionId, 'make it Japandi with more plants')).expect(
      200,
    );
    const raw = (a.body as { assistant_turn: Record<string, unknown> }).assistant_turn;
    // The turn and action keys are exactly the ones the earlier contracts know.
    expect(Object.keys(raw.action as object).sort()).toEqual(['kind']);
    expect(WorkspaceTurn.safeParse(raw).success).toBe(true);
    const payload = (await api('get', `/workspace/projects/${p.id}`, ho.token).expect(200)).body;
    expect(JSON.stringify(payload)).not.toMatch(/"held"|confirm_nonce/);
    expect(WorkspaceProject.safeParse(payload).success).toBe(true);
  });
});

describe('AI-08 follow-up: the style the member names beats the room saved style', () => {
  /** A library style row (the seeds are not loaded here); the slug is the library slug. */
  const style = async (slug: string, name: string) => {
    const [row] = await h.db.sql<{ id: string }[]>`
      INSERT INTO styles (slug, name, status, introduced_in)
      VALUES (${slug}, ${name}, 'active', (SELECT max(version) FROM taxonomy_versions))
      ON CONFLICT (slug) DO UPDATE SET status = 'active'
      RETURNING id`;
    return row!.id;
  };

  it('gen 5: saved Modern Indian, "make it Japandi" with no Japandi row here: the saved style goes', async () => {
    // The planner names style_id 'japandi'; with no row for it the old code kept Modern Indian.
    await h.db.sql`UPDATE styles SET status = 'inactive', spec = NULL WHERE slug = 'japandi'`;
    const modernIndian = await style('modern-indian', 'Modern Indian');
    const p = await project(ho);
    await api('patch', `/workspace/projects/${p.id}`, ho.token)
      .send({ settings: { style_id: modernIndian } })
      .expect(200);
    const a = CreateTurnResponse.parse(
      (await turn(ho, p.id, held(p.versionId, 'make it Japandi with more plants')).expect(200))
        .body,
    ).assistant_turn;
    const [stored] = await h.db.sql<{ style_id: string | null }[]>`
      SELECT action->'held'->'request'->'settings'->>'style_id' AS style_id
        FROM workspace_turns WHERE id = ${a.id}`;
    expect(stored!.style_id).toBeNull();
    const done = TurnDecisionResponse.parse(
      (await confirm(p.id, a.id).expect(200)).body,
    ).assistant_turn;
    // No saved style reaches the worker, so the style the words name decides (LIVE-02).
    const [run] = await h.db.sql<{ slug: string | null; words: string | null }[]>`
      SELECT params->'controls'->>'style_slug' AS slug, params->'controls'->>'prompt_text' AS words
        FROM ai_runs WHERE id = ${done.action!.run_id!}`;
    expect(run!.slug).toBeNull();
    expect(run!.words).toMatch(/japandi/i);
  });

  it('gen 5: a room saved as Modern Indian, then "make it Japandi", queues Japandi', async () => {
    const modernIndian = await style('modern-indian', 'Modern Indian');
    const japandi = await style('japandi', 'Japandi');
    const p = await project(ho);
    await api('patch', `/workspace/projects/${p.id}`, ho.token)
      .send({ settings: { style_id: modernIndian } })
      .expect(200);
    const a = CreateTurnResponse.parse(
      (await turn(ho, p.id, held(p.versionId, 'make it Japandi with more plants')).expect(200))
        .body,
    ).assistant_turn;
    expect(isTurnProposal(a)).toBe(true);
    // What Make it will queue: the held request carries the style the member named.
    const [stored] = await h.db.sql<{ style_id: string | null }[]>`
      SELECT action->'held'->'request'->'settings'->>'style_id' AS style_id
        FROM workspace_turns WHERE id = ${a.id}`;
    expect(stored!.style_id).toBe(japandi);

    const done = TurnDecisionResponse.parse(
      (await confirm(p.id, a.id).expect(200)).body,
    ).assistant_turn;
    // What reaches the worker: the run's controls name Japandi, not the saved Modern Indian.
    const [run] = await h.db.sql<{ style_id: string | null; style_name: string | null }[]>`
      SELECT params->'controls'->>'style_id' AS style_id, params->>'style_name' AS style_name
        FROM ai_runs WHERE id = ${done.action!.run_id!}`;
    expect(run).toEqual({ style_id: japandi, style_name: 'Japandi' });
  });

  it('gen 9: Make it on a proposal stored with the saved style still makes the style the card names', async () => {
    const modernIndian = await style('modern-indian', 'Modern Indian');
    const japandi = await style('japandi', 'Japandi');
    const p = await project(ho);
    await api('patch', `/workspace/projects/${p.id}`, ho.token)
      .send({ settings: { style_id: modernIndian } })
      .expect(200);
    const a = CreateTurnResponse.parse(
      (await turn(ho, p.id, held(p.versionId, 'make it Japandi with more plants')).expect(200))
        .body,
    ).assistant_turn;
    // As stored before the fix (or with the saved style echoed): the held request keeps Modern Indian.
    await h.db.sql`
      UPDATE workspace_turns
         SET action = jsonb_set(action, '{held,request,settings,style_id}', to_jsonb(${modernIndian}::text))
       WHERE id = ${a.id}`;
    const done = TurnDecisionResponse.parse(
      (await confirm(p.id, a.id).expect(200)).body,
    ).assistant_turn;
    const [run] = await h.db.sql<{ style_id: string | null; style_name: string | null }[]>`
      SELECT params->'controls'->>'style_id' AS style_id, params->>'style_name' AS style_name
        FROM ai_runs WHERE id = ${done.action!.run_id!}`;
    expect(run).toEqual({ style_id: japandi, style_name: 'Japandi' });
  });
});
