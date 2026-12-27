import { createHash } from 'node:crypto';
import {
  AdminEvalComparison,
  AdminEvalNextImage,
  AdminEvalNextPair,
  AdminEvalRunList,
  AdminEvalSummaryResponse,
  type AdminEvalImage,
  type RoomEvalCaseResult,
} from '@tatva/contracts';
import postgres from 'postgres';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiGatewayService } from '../src/modules/ai/gateway.service';
import { roundStats } from '../scripts/ai-eval-stats';
import { writeRoomEvalRun } from '../scripts/room-eval';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * ARD 12 (prompt 12 I.6): the staff blind A/B review routes. Role matrix (members and Support are
 * refused), provider names absent from list and pair responses, audited ratings, one rating per
 * rater per pair, reveal only after finishing (or to a super admin), and eval spend counted in the
 * monthly envelope. Signing a link is local (no object store call), so no SeaweedFS write is needed.
 */

let h: Harness;
let ops: string;
let ops2: string;
let sup: string;
let support: string;
let memberToken: string;
let runA: string;
let runB: string;
const server = () => h.app.getHttpServer();

/** The harness's opaque slot: a key never names the provider. */
const slot = (provider: string, id: string) =>
  createHash('sha256').update(`g1:${provider}:${id}`).digest('hex').slice(0, 24);

const caseResult = (id: string, provider: string): RoomEvalCaseResult => ({
  case_id: id,
  kind: 'redesign',
  preservation: 'strict',
  brief: `Warm living room ${id}`,
  status: 'done',
  error_code: null,
  metrics: null,
  judge: null,
  judge_status: 'skipped',
  failures: [],
  latency_ms: 1000,
  cost_paise: 400,
  retries: 0,
  output_refs: [`eval/room-image/v1/g1/${slot(provider, id)}/output-0.png`],
  input_ref: `eval/room-image/v1/g1/${slot(provider, id)}/input.jpg`,
  prompt_version: 'c4',
  compiler_version: 'c4',
  instruction_hash: 'a'.repeat(64),
  seed: 12,
});

async function evalRow(provider: string, model: string, cases: string[]): Promise<string> {
  const results = cases.map((c) => caseResult(c, provider));
  const [r] = await h.db.sql<{ id: string }[]>`
    INSERT INTO ai_eval_runs (capability, set_version, provider, model_id, prompt_version, results, summary, run_by)
    VALUES ('room_redesign', 'room-image/v1', ${provider}, ${model}, 'c4', ${JSON.stringify(results)}::jsonb,
            ${JSON.stringify({ group: 'g1', real: true, cost_paise: 1200 })}::jsonb, 'test')
    RETURNING id`;
  return r!.id;
}

const get = (cookie: string, path: string) =>
  request(server()).get(`/api/v1/admin/ai/eval-runs${path}`).set('Cookie', cookie);
const post = (cookie: string, path: string, body: object) =>
  request(server())
    .post(`/api/v1/admin/ai/eval-runs${path}`)
    .set('Cookie', cookie)
    .set('Origin', ADMIN_ORIGIN)
    .send(body);

async function rateAll(cookie: string, run: string): Promise<number> {
  let n = 0;
  for (;;) {
    const next = AdminEvalNextPair.parse(
      (await get(cookie, `/${run}/pairs/next`).expect(200)).body,
    );
    if (next.state !== 'pair') return n;
    const text = JSON.stringify(next);
    for (const word of ['gemini', 'openai-image', 'gpt-image', 'nano-banana'])
      expect(text).not.toContain(word);
    await post(cookie, `/${run}/ratings`, {
      pair_key: next.pair.pair_key,
      left_ref: next.pair.left.ref,
      right_ref: next.pair.right.ref,
      choice: n % 2 === 0 ? 'left' : 'tie',
      scores: { realism: 4 },
      failures: [],
    }).expect(201);
    n++;
  }
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  ops = await staffSession(h, 'ops-eval@tatva.test', 'ops');
  ops2 = await staffSession(h, 'ops-eval-2@tatva.test', 'ops');
  sup = await staffSession(h, 'founder-eval@tatva.test', 'super_admin');
  support = await staffSession(h, 'support-eval@tatva.test', 'support');
  memberToken = (await memberFactory(h, '9871')('Asha Verma', 'homeowner')).token;
  runA = await evalRow('gemini', 'gemini-nano-banana-2.1', ['c-1', 'c-2', 'c-3']);
  runB = await evalRow('openai-image', 'gpt-image-2', ['c-1', 'c-2', 'c-3']);
});

afterAll(async () => {
  await h?.close();
});

describe('admin eval review', () => {
  it('members and Support are refused; Ops lists runs without provider names', async () => {
    await request(server())
      .get('/api/v1/admin/ai/eval-runs')
      .set(bearer(memberToken))
      // W0.07 (AC-07): was [401, 403, 404]; a member token is not a staff session, so the staff
      // realm answers 401 exactly.
      .expect(401);
    await get(support, '').expect(403);
    const res = await get(ops, '').expect(200);
    const list = AdminEvalRunList.parse(res.body);
    expect(list.data.map((r) => r.id).sort()).toEqual([runA, runB].sort());
    expect(list.data[0]).toMatchObject({
      case_count: 3,
      pair_count: 3,
      rated_by_me: 0,
      real: true,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/gemini|openai/);
    await get(ops, '/not-a-uuid/pairs/next').expect(404);
  });

  it('pairs are blind, signed for 5 minutes, and progress through the run', async () => {
    const next = AdminEvalNextPair.parse((await get(ops, `/${runA}/pairs/next`).expect(200)).body);
    expect(next.state).toBe('pair');
    if (next.state !== 'pair') return;
    expect(next.pair).toMatchObject({ position: 1, total: 3, case_id: 'c-1', expires_in_s: 300 });
    expect(next.pair.left.ref).not.toBe(next.pair.right.ref);
    expect(next.pair.input_url).toContain('X-Amz-Expires=300');
    expect(next.pair.left.url).not.toContain('gemini');
    expect(next.pair.brief).toBe('Warm living room c-1');
  });

  it('a rating is audited and unique per rater and pair; wrong refs are refused', async () => {
    const next = AdminEvalNextPair.parse((await get(ops, `/${runA}/pairs/next`).expect(200)).body);
    if (next.state !== 'pair') throw new Error('no pair');
    const body = {
      pair_key: next.pair.pair_key,
      left_ref: next.pair.left.ref,
      right_ref: next.pair.right.ref,
      choice: 'right',
      scores: { realism: 3, still_my_room: 4 },
      failures: ['floating_object'],
    };
    await post(ops, `/${runA}/ratings`, { ...body, left_ref: 'nope' }).expect(404);
    await post(ops, `/${runA}/ratings`, body).expect(201);
    await post(ops, `/${runA}/ratings`, body).expect(409);
    const [a] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log WHERE action = 'ai.eval_rating' AND entity_id = ${runA}::uuid`;
    expect(a!.n).toBe(1);
    const after = AdminEvalNextPair.parse((await get(ops, `/${runA}/pairs/next`).expect(200)).body);
    expect(after.state === 'pair' && after.pair.position).toBe(2);
  });

  it('providers stay hidden until the rater finishes; a super admin sees them early', async () => {
    const hidden = AdminEvalSummaryResponse.parse(
      (await get(ops, `/${runA}/summary`).expect(200)).body,
    );
    expect(hidden).toEqual({ state: 'hidden', rated: 1, total: 3 });
    const early = AdminEvalSummaryResponse.parse(
      (await get(sup, `/${runA}/summary`).expect(200)).body,
    );
    expect(early.state).toBe('revealed');
    expect(await rateAll(ops, runA)).toBe(2);
    expect(await rateAll(ops2, runA)).toBe(3);
    const done = AdminEvalNextPair.parse((await get(ops, `/${runA}/pairs/next`).expect(200)).body);
    expect(done).toEqual({ state: 'done', rated: 3 });
    const shown = AdminEvalSummaryResponse.parse(
      (await get(ops, `/${runA}/summary`).expect(200)).body,
    );
    if (shown.state !== 'revealed') throw new Error('hidden');
    expect(shown.raters).toBe(2);
    expect(shown.ratings).toBe(6);
    expect(shown.candidates.map((c) => c.provider).sort()).toEqual(['gemini', 'openai-image']);
    const total = shown.candidates.reduce((s, c) => s + c.wins + c.losses + c.ties + c.both_bad, 0);
    expect(total).toBe(12);
  });

  it('LIVE-02 F-3: the writer stores objects with a raw client and with the app client', async () => {
    const row = {
      capability: 'room_redesign' as const,
      provider: 'gemini',
      model_id: 'gemini-nano-banana-2.1',
      prompt_version: 'c5',
      results: [caseResult('w-1', 'gemini')],
      summary: { group: 'g-write', real: true, cost_paise: 0 } as never,
      run_by: 'test',
    };
    const raw = postgres(h.db.url, { max: 1, onnotice: () => undefined });
    try {
      const ids = [
        await writeRoomEvalRun(raw as never, row),
        await writeRoomEvalRun(h.db.sql as never, row),
      ];
      const types = await h.db.sql<{ s: string; r: string }[]>`
        SELECT jsonb_typeof(summary) AS s, jsonb_typeof(results) AS r FROM ai_eval_runs
         WHERE id = ANY (${ids}::uuid[])`;
      expect(types).toEqual([
        { s: 'object', r: 'array' },
        { s: 'object', r: 'array' },
      ]);
    } finally {
      await raw.end();
    }
  });

  it('LIVE-02 F-3: a double-encoded duplicate is parsed but not counted twice or listed', async () => {
    const gateway = h.app.get(AiGatewayService);
    const before = await gateway.monthSpend();
    const results = [caseResult('c-1', 'gemini')];
    // As staging row 4172ad2a: the same round as runA, stored as a JSON string.
    const [dup] = await h.db.sql<{ id: string }[]>`
      INSERT INTO ai_eval_runs (capability, set_version, provider, model_id, prompt_version, results, summary, run_by)
      VALUES ('room_redesign', 'room-image/v1', 'gemini', 'gemini-nano-banana-2.1', 'c4',
              to_jsonb(${JSON.stringify(results)}::text),
              to_jsonb(${JSON.stringify({ group: 'g1', real: true, cost_paise: 1200 })}::text), 'test')
      RETURNING id`;
    const [t] = await h.db.sql<{ s: string }[]>`
      SELECT jsonb_typeof(summary) AS s FROM ai_eval_runs WHERE id = ${dup!.id}::uuid`;
    expect(t!.s).toBe('string');
    expect(await gateway.monthSpend()).toBe(before);
    const list = AdminEvalRunList.parse((await get(ops, '').expect(200)).body);
    expect(list.data.map((r) => r.id)).not.toContain(dup!.id);
    // A lone string row (no object twin) is parsed and counted.
    await h.db.sql`
      INSERT INTO ai_eval_runs (capability, set_version, provider, model_id, prompt_version, results, summary, run_by)
      VALUES ('room_redesign', 'room-image/v1', 'gemini', 'gemini-nano-banana-2.1', 'c4',
              to_jsonb(${JSON.stringify(results)}::text),
              to_jsonb(${JSON.stringify({ group: 'g-lone', real: true, cost_paise: 300 })}::text), 'test')`;
    expect((await gateway.monthSpend()) - before).toBe(300);
    await h.db
      .sql`DELETE FROM ai_eval_runs WHERE summary #>> '{}' LIKE '%g-lone%' OR id = ${dup!.id}::uuid`;
  });

  it('eval spend counts against the monthly AI envelope', async () => {
    const gateway = h.app.get(AiGatewayService);
    const before = await gateway.monthSpend();
    await evalRow('gemini', 'gemini-nano-banana-2.1', ['c-9']);
    expect((await gateway.monthSpend()) - before).toBe(1200);
  });
});

/**
 * AI-11 (FR-4, FR-5): single pictures rated blind, and the comparison of a round's candidates. One
 * round holds the same model at 1K and at 2K, so the matrix id is what tells them apart.
 */
describe('admin eval pictures and comparison', () => {
  const GROUP = 'round-ai11';
  let one: string;
  let two: string;
  let raters: string[];
  const NAMES = /gemini|nano-banana|standard-1k|standard-2k|Japandi bedroom/;

  const candidateRow = async (candidate: string) => {
    const results = ['p-1', 'p-2'].map((c) => ({
      ...caseResult(c, candidate),
      brief: `Calm Japandi bedroom ${c}`,
      image_latency_ms: 20_000,
      image_cost_paise: candidate === 'standard-1k' ? 330 : 480,
    }));
    const [r] = await h.db.sql<{ id: string }[]>`
      INSERT INTO ai_eval_runs (capability, set_version, provider, model_id, prompt_version, results, summary, run_by)
      VALUES ('room_redesign', 'room-image/v1', 'gemini', 'gemini-nano-banana-2.1', 'c4',
              ${JSON.stringify(results)}::text::jsonb,
              ${JSON.stringify({
                group: GROUP,
                real: true,
                cost_paise: 0,
                candidate: {
                  id: candidate,
                  label: candidate,
                  long_edge: candidate === 'standard-1k' ? 1024 : 2048,
                  orchestration_model: null,
                },
              })}::text::jsonb, 'test')
      RETURNING id`;
    return r!.id;
  };
  const nextImage = async (cookie: string, run: string) =>
    AdminEvalNextImage.parse((await get(cookie, `/${run}/images/next`).expect(200)).body);
  const roundOf = async (cookie: string) => {
    const res = await get(cookie, '/comparison').expect(200);
    const body = AdminEvalComparison.parse(res.body);
    const round = body.rounds.find((r) => [one, two].includes(r.eval_run_id))!;
    return { body, round, text: JSON.stringify(round) };
  };
  const answer = (image: AdminEvalImage, over: object = {}) => ({
    ref: image.ref,
    quality: 4,
    style: 'japandi',
    flags: [],
    ...over,
  });
  /** Rates every picture and every pair left in the round. */
  async function finish(cookie: string): Promise<number> {
    let n = 0;
    for (;;) {
      const next = await nextImage(cookie, one);
      if (next.state !== 'image') break;
      expect(JSON.stringify(next)).not.toMatch(NAMES);
      await post(cookie, `/${one}/images/ratings`, answer(next.image)).expect(201);
      n++;
    }
    await rateAll(cookie, one);
    return n;
  }

  beforeAll(async () => {
    one = await candidateRow('standard-1k');
    two = await candidateRow('standard-2k');
    raters = [
      await staffSession(h, 'rater-a@tatva.test', 'ops'),
      await staffSession(h, 'rater-b@tatva.test', 'ops'),
      await staffSession(h, 'rater-c@tatva.test', 'ops'),
    ];
  });

  it('members and Support are refused on every new route', async () => {
    for (const path of ['/comparison', `/${one}/images/next`]) {
      await get(support, path).expect(403);
      await request(server())
        .get(`/api/v1/admin/ai/eval-runs${path}`)
        .set(bearer(memberToken))
        .expect(401);
    }
    const body = { ref: 'x', quality: 3, style: null, flags: [] };
    await post(support, `/${one}/images/ratings`, body).expect(403);
  });

  it('a picture carries no model, provider, candidate or brief, and four styles with the right one', async () => {
    const next = await nextImage(raters[0]!, one);
    if (next.state !== 'image') throw new Error('no picture');
    expect(JSON.stringify(next)).not.toMatch(NAMES);
    // Both candidates are in one queue, whichever run opened it.
    expect(next.image).toMatchObject({ left: 4, total: 4, kind: 'redesign' });
    expect(next.image.url).toContain('X-Amz-Expires=300');
    const slugs = next.image.styles!.map((s) => s.slug);
    expect(new Set(slugs).size).toBe(4);
    expect(slugs).toContain('japandi');
    expect((await nextImage(raters[0]!, two)).state).toBe('image');
  });

  it('a rating needs a style from the four, is kept once per rater, and is audited without the model', async () => {
    const next = await nextImage(raters[0]!, one);
    if (next.state !== 'image') throw new Error('no picture');
    const url = `/${one}/images/ratings`;
    const { image } = next;
    await post(raters[0]!, url, answer(image, { style: null })).expect(400);
    const outside = ['japandi', 'rustic', 'art-deco', 'industrial', 'biophilic', 'transitional'];
    const shown = image.styles!.map((s) => s.slug as string);
    const not = outside.find((s) => !shown.includes(s))!;
    await post(raters[0]!, url, answer(image, { style: not })).expect(400);
    await post(raters[0]!, url, answer(image, { quality: 6 })).expect(400);
    await post(raters[0]!, url, answer(image, { ref: 'unknown' })).expect(404);
    await post(raters[0]!, url, answer(image)).expect(201);
    await post(raters[0]!, url, answer(image)).expect(409);
    const [row] = await h.db.sql<{ style_right: boolean; eval_run_id: string }[]>`
      SELECT style_right, eval_run_id FROM ai_eval_image_ratings WHERE output_ref = ${image.ref}`;
    expect(row!.style_right).toBe(true);
    expect([one, two]).toContain(row!.eval_run_id);
    const audits = await h.db.sql<{ after: unknown }[]>`
      SELECT after FROM audit_log WHERE action = 'ai.eval_image_rating'`;
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits)).not.toMatch(NAMES);
    const after = await nextImage(raters[0]!, one);
    expect(after.state === 'image' && after.image.left).toBe(3);
    expect(after.state === 'image' && after.image.ref).not.toBe(image.ref);
  });

  it('the comparison hides the models until a rater has finished, and shows no verdict before three raters', async () => {
    const hidden = await roundOf(raters[0]!);
    expect(hidden.round).toMatchObject({ state: 'hidden', pictures_left: 3, pictures: 4 });
    expect(hidden.text).not.toMatch(NAMES);
    expect(hidden.body).toMatchObject({ min_raters: 3, report_only: true });
    expect(await finish(raters[0]!)).toBe(3);
    expect(await finish(raters[1]!)).toBe(4);
    const { round } = await roundOf(raters[0]!);
    if (round.state !== 'revealed') throw new Error('hidden');
    expect(round.candidates.map((c) => c.stats.candidate)).toEqual(['standard-1k', 'standard-2k']);
    expect(round.candidates.map((c) => c.result)).toEqual([
      'not_enough_ratings',
      'not_enough_ratings',
    ]);
    expect(round.recommended).toBeNull();
    // The super admin sees it early, as in the pair review.
    expect((await roundOf(sup)).round.state).toBe('revealed');
  });

  it('with three raters each candidate has its verdict, and the cheapest that passes is named', async () => {
    expect(await finish(raters[2]!)).toBe(4);
    const { round } = await roundOf(raters[2]!);
    if (round.state !== 'revealed') throw new Error('hidden');
    expect(round.candidates.map((c) => c.result)).toEqual(['pass', 'pass']);
    expect(round.candidates[0]!.stats).toMatchObject({
      median_rating: 4,
      min_raters: 3,
      style_identified_rate: 1,
      p50_ms: 20_000,
      mean_cost_paise: 330,
    });
    expect(round.recommended).toBe('standard-1k');
    const done = await nextImage(raters[2]!, one);
    expect(done).toEqual({ state: 'done', rated: 4 });
  });

  it('a round is never cut in two, however many runs came between its candidates', async () => {
    const put = (group: string, candidate: string, ago: string, n = 1) => h.db.sql`
      INSERT INTO ai_eval_runs (capability, set_version, provider, model_id, prompt_version, results, summary, run_by, created_at)
      SELECT 'room_redesign', 'room-image/v1', 'gemini', 'test-model', 'c4', '[]'::jsonb,
             jsonb_build_object('group', ${group}::text, 'real', true, 'cost_paise', 0, 'candidate',
               jsonb_build_object('id', ${candidate}::text, 'label', 'x', 'long_edge', 1024, 'orchestration_model', NULL)),
             'test', now() - ${ago}::interval
        FROM generate_series(1, ${n}::int)`;
    await put('round-wide', 'late-one', '0 hours');
    await put('round-between', 'filler', '1 hour', 100);
    await put('round-wide', 'early-one', '2 hours');
    const body = AdminEvalComparison.parse((await get(sup, '/comparison').expect(200)).body);
    const names = body.rounds.map((r) =>
      r.state === 'revealed' ? r.candidates.map((c) => c.stats.candidate) : [],
    );
    expect(names).toContainEqual(['early-one', 'late-one']);
    await h.db
      .sql`DELETE FROM ai_eval_runs WHERE summary->>'group' IN ('round-wide', 'round-between')`;
  });

  it('the statistics file the report reads holds the same figures as the screen', async () => {
    const { round } = await roundOf(sup);
    if (round.state !== 'revealed') throw new Error('hidden');
    const file = await roundStats(h.db.sql as never, GROUP);
    expect(file).toEqual({ group: GROUP, candidates: round.candidates.map((c) => c.stats) });
    expect(await roundStats(h.db.sql as never, 'no-such-round')).toBeNull();
  });

  it('one model at two sizes stays two candidates in the pair results', async () => {
    const res = AdminEvalSummaryResponse.parse(
      (await get(sup, `/${one}/summary`).expect(200)).body,
    );
    if (res.state !== 'revealed') throw new Error('hidden');
    expect(res.candidates.map((c) => c.model_id).sort()).toEqual([
      'gemini-nano-banana-2.1 (standard-1k)',
      'gemini-nano-banana-2.1 (standard-2k)',
    ]);
  });

  it('an edit has no style question, and a run with no stored pictures has nothing to rate', async () => {
    const insert = async (group: string, result: RoomEvalCaseResult) => {
      const [r] = await h.db.sql<{ id: string }[]>`
        INSERT INTO ai_eval_runs (capability, set_version, provider, model_id, prompt_version, results, summary, run_by)
        VALUES ('room_edit', 'room-image/v1', 'gemini', 'gemini-nano-banana-2.1', 'e1',
                ${JSON.stringify([result])}::text::jsonb,
                ${JSON.stringify({ group, real: true, cost_paise: 0 })}::text::jsonb, 'test')
        RETURNING id`;
      return r!.id;
    };
    const edit = await insert('round-edit', { ...caseResult('e-1', 'gemini'), kind: 'edit' });
    const next = await nextImage(ops, edit);
    if (next.state !== 'image') throw new Error('no picture');
    expect(next.image.styles).toBeNull();
    await post(ops, `/${edit}/images/ratings`, answer(next.image)).expect(400);
    await post(ops, `/${edit}/images/ratings`, answer(next.image, { style: null })).expect(201);
    const bare = await insert('round-bare', { ...caseResult('e-2', 'gemini'), output_refs: [] });
    expect(await nextImage(ops, bare)).toEqual({ state: 'empty' });
  });
});
