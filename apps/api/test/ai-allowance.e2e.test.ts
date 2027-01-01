import { randomUUID } from 'node:crypto';
import type { AiRegistry } from '@tatva/ai';
import { AiAllowance, AdminAiEnvelope, AiMemberUsage } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { UserActor } from '../src/common/access/current-user.decorator';
import { AiGatewayService } from '../src/modules/ai/gateway.service';
import { AiMetricsService } from '../src/modules/ai/metrics.service';
import { AI_REGISTRY } from '../src/modules/ai/registry.token';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * AI-10: the member allowance (`GET /ai/allowance`), the limit at the last use under parallel
 * requests, the per-picture cost ceiling (`ai.run_ceiling_paise`, refused before any run row or
 * provider call) and the staff envelope figures. The fake adapter prices nothing, so the estimate
 * is a test value of 500 paise; no provider is called anywhere in this file.
 */

let h: Harness;
let gateway: AiGatewayService;
let metrics: AiMetricsService;
let a: { token: string; userId: string };
let b: { token: string; userId: string };
const ESTIMATE = 500;
const CAP = 'design_brief' as const;

const server = () => h.app.getHttpServer();
const actor = (userId: string) => ({ kind: 'user', userId }) as unknown as UserActor;
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const unset = (key: string) => h.db.sql`DELETE FROM settings WHERE key = ${key}`;

async function consent(who: { token: string }, noticeId: string) {
  await request(server())
    .post('/api/v1/me/consents')
    .set(bearer(who.token))
    .set('Idempotency-Key', randomUUID())
    .send({ action: 'given', consents: [{ notice_id: noticeId, purposes: ['ai_processing'] }] })
    .expect((res) => {
      if (res.status >= 300) throw new Error(`consent ${res.status}`);
    });
}

async function priceText(paise = ESTIMATE) {
  const [routes] = await h.db.sql<
    { value: unknown }[]
  >`SELECT value FROM settings WHERE key = 'ai.routes'`;
  const [providers] = await h.db.sql<
    { value: unknown }[]
  >`SELECT value FROM settings WHERE key = 'ai.providers'`;
  const registry = h.app.get<AiRegistry>(AI_REGISTRY);
  const fake = registry.resolve(CAP, routes!.value as never, providers!.value as never).primary;
  return vi.spyOn(fake, 'estimate').mockReturnValue({ paise, basis: 'test estimate' });
}

/** The member's uses in the current window of `periodDays`, written as the worker would. */
async function setUsed(userId: string, count: number, periodDays = 30) {
  const periodMs = periodDays * 86_400_000;
  const start = new Date(Math.floor(Date.now() / periodMs) * periodMs).toISOString().slice(0, 10);
  await h.db.sql`DELETE FROM ai_usage WHERE user_id = ${userId} AND capability = ${CAP}`;
  if (count > 0)
    await h.db.sql`
      INSERT INTO ai_usage (user_id, capability, period_start, count)
      VALUES (${userId}, ${CAP}::ai_capability, ${start}::date, ${count})`;
}

async function closeQueued(userIds: string[]) {
  await h.db.sql`UPDATE ai_runs SET status = 'cancelled', reserved_paise = 0, finished_at = now()
                  WHERE user_id = ANY (${userIds}::uuid[]) AND status IN ('queued', 'running', 'partial')`;
}

const allowance = async (who: { token: string }) => {
  const res = await request(server()).get('/api/v1/ai/allowance').set(bearer(who.token));
  expect(res.status).toBe(200);
  return AiAllowance.parse(res.body);
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  gateway = h.app.get(AiGatewayService);
  metrics = h.app.get(AiMetricsService);
  const make = memberFactory(h, '97810');
  a = await make('Tara Kapoor', 'homeowner');
  b = await make('Neel Arora', 'homeowner');
  const [n] = await h.db.sql<
    { id: string }[]
  >`SELECT id FROM legal_notices WHERE kind = 'ai_processing'`;
  await setting('features.ai', { enabled: true });
  await consent(a, n!.id);
  await consent(b, n!.id);
  await setting('ai.capabilities', { [CAP]: true });
  await setting('ai.kill_switch', false);
  await setting('ai.paused_capabilities', []);
  await unset('ai.envelope_paise_month');
  await unset('ai.run_ceiling_paise');
  await setting('ai.limits', { [CAP]: { count: 3, period_days: 30, warn_at: 1 } });
});

afterAll(async () => {
  if (h) {
    await unset('ai.limits');
    await unset('ai.run_ceiling_paise');
    await unset('ai.envelope_paise_month');
    await unset('ai.envelope_alert_pct');
  }
  await h?.close();
});

describe('AI-10 GET /ai/allowance', () => {
  it('FR-1, FR-3: a new member starts full, with the first result free', async () => {
    await setUsed(a.userId, 0);
    const body = await allowance(a);
    const entry = body.capabilities.find((c) => c.capability === CAP);
    // Stored as uses made (1 of 3), answered as uses left (2).
    expect(entry).toMatchObject({ limit: 3, used: 0, remaining: 3, warn_at: 2, period_days: 30 });
    expect(Date.parse(entry!.next_free_at)).toBeGreaterThan(Date.now());
    expect(body.first_free_available).toBe(true);
    expect(body.paused).toBe(false);
    // Only capabilities with a limit in force are listed: nothing is invented.
    expect(body.capabilities.map((c) => c.capability)).toEqual([CAP]);
  });

  it('FR-2: the counter follows the server count, and the limit refuses with the same date', async () => {
    await setUsed(a.userId, 3);
    const body = await allowance(a);
    const entry = body.capabilities.find((c) => c.capability === CAP)!;
    expect(entry).toMatchObject({ used: 3, remaining: 0 });
    const refused = await gateway
      .createRun(actor(a.userId), {
        capability: CAP,
        inputFileIds: [],
        userText: 'A calm reading corner',
        params: { allowance: randomUUID() },
      })
      .catch((e: unknown) => e);
    expect(refused).toMatchObject({
      code: 'AI_LIMIT_REACHED',
      details: { reset_at: entry.next_free_at },
    });
    // A returned use (the worker's refund lowers the count) frees one at once.
    await setUsed(a.userId, 2);
    expect((await allowance(a)).capabilities[0]).toMatchObject({ used: 2, remaining: 1 });
    await setUsed(a.userId, 0);
  });

  it('is the member’s own: another member’s uses never show', async () => {
    await setUsed(b.userId, 3);
    await setUsed(a.userId, 1);
    expect((await allowance(a)).capabilities[0]).toMatchObject({ used: 1, remaining: 2 });
    await setUsed(b.userId, 0);
    await setUsed(a.userId, 0);
  });

  it('GET /ai/usage: what each run used, the typical time, and nothing of anybody else', async () => {
    const read = (who: { token: string }) =>
      request(server()).get('/api/v1/ai/usage').set(bearer(who.token));
    expect((await read(a).expect(404)).body.error.code).toBe('NOT_FOUND');
    await setting('features.mvx_ai_allowance', { enabled: true });
    const run = async (
      userId: string,
      status: string,
      o: { started?: boolean; output?: object; params?: object; cap?: string; ms?: number } = {},
    ) => {
      const [r] = await h.db.sql<{ id: string }[]>`
        INSERT INTO ai_runs (user_id, capability, status, prompt_version, input_hash, consent_version,
                             data_left_india, started_at, output, params, latency_ms)
        VALUES (${userId}, ${o.cap ?? 'room_redesign'}::ai_capability, ${status}::ai_run_status, 'test',
                ${'b'.repeat(64)}, 'v1', false,
                ${o.started === false ? null : new Date().toISOString()}::timestamptz,
                ${JSON.stringify(o.output ?? {})}::jsonb, ${JSON.stringify(o.params ?? {})}::jsonb,
                ${o.ms ?? null})
        RETURNING id`;
      return r!.id;
    };
    const used = await run(a.userId, 'done');
    const back = await run(a.userId, 'failed', { output: { usage_returned: true } });
    const never = await run(a.userId, 'cancelled', { started: false });
    const edit = await run(a.userId, 'done', {
      cap: 'room_edit',
      params: { surface_steps: [{}, {}, {}] },
    });
    const theirs = await run(b.userId, 'done');
    const first = AiMemberUsage.parse((await read(a).expect(200)).body);
    const by = (id: string) => first.runs.find((r) => r.run_id === id);
    expect(by(used)).toMatchObject({ use: 'used', uses: 1 });
    expect(by(back)).toMatchObject({ use: 'returned' });
    expect(by(never)).toMatchObject({ use: 'returned' });
    expect(by(edit)).toMatchObject({ use: 'used', uses: 3 });
    expect(by(theirs)).toBeUndefined();
    // Too few runs to say how long it takes: nothing is said.
    expect(first.typical).toEqual([]);
    for (let i = 0; i < 10; i += 1) await run(b.userId, 'done', { ms: 23_000 + i * 100 });
    const later = AiMemberUsage.parse((await read(a).expect(200)).body);
    expect(later.typical).toEqual([{ capability: 'room_redesign', seconds: 25 }]);
    await setting('features.mvx_ai_allowance', { enabled: false });
  });

  it('answers 401 without a session', async () => {
    await request(server()).get('/api/v1/ai/allowance').expect(401);
  });
});

describe('AI-10 AC-4 the last use under parallel requests', () => {
  it('20 trials of parallel requests at the last use each admit at most one run', async () => {
    const spy = await priceText(1);
    try {
      for (let trial = 0; trial < 20; trial += 1) {
        await setUsed(a.userId, 2);
        const results = await Promise.allSettled(
          Array.from({ length: 3 }, (_, i) =>
            gateway.createRun(actor(a.userId), {
              capability: CAP,
              inputFileIds: [],
              userText: 'A bright kitchen',
              params: { race: randomUUID(), i },
            }),
          ),
        );
        const made = results.filter((r) => r.status === 'fulfilled');
        expect(made.length).toBeLessThanOrEqual(1);
        for (const r of results.filter((x) => x.status === 'rejected'))
          expect(['AI_RUN_IN_PROGRESS', 'AI_LIMIT_REACHED']).toContain(
            (r.reason as { code: string }).code,
          );
        const [n] = await h.db.sql<{ n: number }[]>`
          SELECT count(*)::int AS n FROM ai_runs
           WHERE user_id = ${a.userId} AND capability = ${CAP} AND status = 'queued'`;
        expect(n!.n).toBeLessThanOrEqual(1);
        await closeQueued([a.userId]);
      }
    } finally {
      spy.mockRestore();
      await closeQueued([a.userId]);
      await setUsed(a.userId, 0);
    }
  });
});

describe('AI-10 FR-5 the per-picture cost ceiling', () => {
  it('AC-5: a run projected above the ceiling is refused before any run row exists', async () => {
    const spy = await priceText(ESTIMATE);
    try {
      await setting('ai.run_ceiling_paise', ESTIMATE - 1);
      const before = await h.db.sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM ai_runs WHERE user_id = ${b.userId}`;
      for (let i = 0; i < 10; i += 1) {
        const err = await gateway
          .createRun(actor(b.userId), {
            capability: CAP,
            inputFileIds: [],
            userText: 'A large living room',
            params: { ceiling: randomUUID() },
          })
          .catch((e: unknown) => e);
        expect(err).toMatchObject({
          code: 'AI_RUN_TOO_LARGE',
          details: { ceiling_paise: ESTIMATE - 1, estimate_paise: ESTIMATE },
        });
      }
      const after = await h.db.sql<{ n: number }[]>`
        SELECT count(*)::int AS n FROM ai_runs WHERE user_id = ${b.userId}`;
      expect(after[0]!.n).toBe(before[0]!.n);
    } finally {
      spy.mockRestore();
      await unset('ai.run_ceiling_paise');
    }
  });

  it('a run at the ceiling passes, and no stored ceiling enforces none', async () => {
    const spy = await priceText(ESTIMATE);
    try {
      await setting('ai.run_ceiling_paise', ESTIMATE);
      const run = await gateway.createRun(actor(b.userId), {
        capability: CAP,
        inputFileIds: [],
        userText: 'A small balcony',
        params: { at: randomUUID() },
      });
      expect(run.replayed).toBe(false);
      await closeQueued([b.userId]);
      await unset('ai.run_ceiling_paise');
      await expect(gateway.assertWithinCeiling(1_000_000)).resolves.toBeUndefined();
    } finally {
      spy.mockRestore();
      await closeQueued([b.userId]);
      await unset('ai.run_ceiling_paise');
    }
  });

  it('the ceiling is per picture: four pictures at 450 each pass a 500 ceiling', async () => {
    await setting('ai.run_ceiling_paise', 500);
    try {
      await expect(gateway.assertWithinCeiling(1800, 4)).resolves.toBeUndefined();
      await expect(gateway.assertWithinCeiling(2400, 4)).rejects.toMatchObject({
        code: 'AI_RUN_TOO_LARGE',
      });
      // A nonsense picture count never divides the estimate away.
      await expect(gateway.assertWithinCeiling(600, 0)).rejects.toMatchObject({
        code: 'AI_RUN_TOO_LARGE',
      });
    } finally {
      await unset('ai.run_ceiling_paise');
    }
  });
});

describe('AI-10 FR-6 and FR-10 the staff envelope figures', () => {
  it('alerts at the threshold and pauses at the cap, counting reservations in flight', async () => {
    const spent = await gateway.monthSpend();
    await setting('ai.envelope_paise_month', Math.max(1, Math.ceil(spent / 0.9)));
    await unset('ai.envelope_alert_pct');
    let fig = AdminAiEnvelope.parse(await metrics.envelope());
    expect(fig.alert_pct).toBe(80);
    expect(fig.spend_paise).toBe(Math.round(spent));
    if (spent > 0) expect(fig.alert).toBe(true);
    expect(fig.run_ceiling_paise).toBeNull();

    await setting('ai.envelope_alert_pct', 100);
    fig = AdminAiEnvelope.parse(await metrics.envelope());
    expect(fig.alert_pct).toBe(100);

    await setting('ai.envelope_paise_month', 0);
    fig = AdminAiEnvelope.parse(await metrics.envelope());
    expect(fig.paused).toBe(true);
    expect((await allowance(a)).paused).toBe(true);
    await unset('ai.envelope_paise_month');
    expect((await allowance(a)).paused).toBe(false);
  });
});
