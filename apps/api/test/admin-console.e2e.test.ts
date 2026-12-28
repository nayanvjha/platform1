import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Queue, Worker } from 'bullmq';
import request from 'supertest';
import { MAINTENANCE_JOBS } from '../src/infra/infra.module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AdminAiSpend,
  AdminAuditPage,
  AdminGeometryHealth,
  AdminProviderHealth,
  AdminQueues,
} from '@tatva/contracts';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * G-25: the console reads. AI spend and queues are ops reads (support refused); the audit log is
 * super admin only, needs a reason and writes its own `audit.query` row; no answer carries a key.
 */
let h: Harness;
let ops: string;
let support: string;
let superAdmin: string;
const get = (cookie: string, path: string) =>
  request(h.app.getHttpServer())
    .get(`/api/v1/admin${path}`)
    .set('Origin', ADMIN_ORIGIN)
    .set('Cookie', cookie);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  ops = await staffSession(h, 'g25-ops@tatva.test', 'ops');
  support = await staffSession(h, 'g25-support@tatva.test', 'support');
  superAdmin = await staffSession(h, 'g25-super@tatva.test', 'super_admin');
});
afterAll(async () => {
  await h?.close();
});

describe('console reads (G-25)', () => {
  it('shows the month spend by capability as estimates, to ops and not to support', async () => {
    const [u] = await h.db.sql<
      { id: string }[]
    >`INSERT INTO users (phone) VALUES ('+919000025001') RETURNING id`;
    await h.db.sql`
      INSERT INTO ai_runs (user_id, capability, status, prompt_version, input_hash, consent_version, data_left_india, cost_paise, credits_charged)
      VALUES (${u!.id}, 'room_redesign', 'done', 'p1', ${'b'.repeat(64)}, 'v1', true, 1300, 2)`;
    const res = await get(ops, '/ai/spend').expect(200);
    const s = AdminAiSpend.parse(res.body);
    expect(s.by_capability.find((r) => r.capability === 'room_redesign')).toMatchObject({
      done: 1,
      spent_paise: 1300,
      credits_charged: 2,
      data_left_india: 1,
    });
    expect(s.basis).toMatch(/not invoices/);
    await get(support, '/ai/spend').expect(403);
  });

  it('counts every queue (ids only for failed jobs), to ops and not to support', async () => {
    const q = AdminQueues.parse((await get(ops, '/ops/queues').expect(200)).body);
    expect(q.available).toBe(true);
    expect(q.queues.map((x) => x.name)).toEqual([
      'media',
      'maintenance',
      'ai',
      'exports',
      'canvas-export',
    ]);
    await get(support, '/ops/queues').expect(403);
  });

  it('reads the audit log for super admin only, with a reason, and audits the read', async () => {
    await get(ops, '/audit').set('X-Action-Reason', 'look').expect(403);
    await get(superAdmin, '/audit').expect(400);
    const page = AdminAuditPage.parse(
      (
        await get(superAdmin, '/audit?limit=5')
          .set('X-Action-Reason', encodeURIComponent('Monthly audit review'))
          .expect(200)
      ).body,
    );
    expect(page.data.length).toBeGreaterThan(0);
    const [row] = await h.db.sql<
      { reason: string }[]
    >`SELECT reason FROM audit_log WHERE action = 'audit.query' ORDER BY id DESC LIMIT 1`;
    expect(row!.reason).toBe('Monthly audit review');
    // Paging by id goes back in time without repeats.
    if (page.next_cursor) {
      const next = AdminAuditPage.parse(
        (
          await get(superAdmin, `/audit?limit=5&cursor=${page.next_cursor}`)
            .set('X-Action-Reason', 'paging')
            .expect(200)
        ).body,
      );
      expect(next.data.every((r) => BigInt(r.id) < BigInt(page.next_cursor!))).toBe(true);
    }
  });

  it("says which switch a settings change moved, and never another setting's value (QA-09)", async () => {
    const entry = (key: string, before: object | number, after: object | number, reason: string) =>
      h.db.sql`
        INSERT INTO audit_log (actor_type, action, entity_type, reason, before, after)
        VALUES ('system', 'settings.update', 'setting', ${reason},
                ${JSON.stringify({ key, value: before })}::text::jsonb, ${JSON.stringify({ key, value: after })}::text::jsonb)`;
    const flags = (on: boolean) => ({ overrides: { mvx_pro_claims: on } });
    await entry('features.flags', flags(false), flags(true), 'TEST switch on');
    await entry('ai.budget', 5, 9, 'TEST budget');
    const page = AdminAuditPage.parse(
      (
        await get(superAdmin, '/audit?action=settings.update&limit=20')
          .set('X-Action-Reason', 'switch history')
          .expect(200)
      ).body,
    );
    const changeOf = (reason: string) => page.data.find((r) => r.reason === reason)?.change;
    expect(changeOf('TEST switch on')).toBe('mvx_pro_claims: off to on');
    expect(changeOf('TEST budget')).toBe('ai.budget');
  });

  it('lists failed jobs, refuses acting while the switch is off, and discards or refuses a retry with a reason, audited', async () => {
    const post = (path: string) =>
      request(h.app.getHttpServer())
        .post(`/api/v1/admin${path}`)
        .set('Origin', ADMIN_ORIGIN)
        .set('Cookie', ops);
    const [f] = await h.db.sql<{ id: string }[]>`
      INSERT INTO job_failures (queue, job_name, job_id, attempts, error_class, object_ref)
      VALUES ('maintenance', 'j52-sweep', 'gone-1', 1, 'TypeError', '{"export_id":"abc"}') RETURNING id`;
    const list = await get(ops, '/ops/job-failures').expect(200);
    expect(list.body).toMatchObject({
      enabled: false,
      data: [{ id: f!.id, object_ref: { export_id: 'abc' }, status: 'open' }],
    });
    await get(support, '/ops/job-failures').expect(403);
    await post(`/ops/job-failures/${f!.id}/discard`)
      .set('X-Action-Reason', 'Known bad')
      .expect(404);
    await h.db
      .sql`INSERT INTO settings (key, value, description) VALUES ('features.admin_job_failures', '{"enabled":true}', 'test')
                   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    const retry = await post(`/ops/job-failures/${f!.id}/retry`)
      .set('X-Action-Reason', 'Try again')
      .expect(409);
    expect(retry.body.error.code).toBe('JOB_NOT_RETRYABLE');
    const done = await post(`/ops/job-failures/${f!.id}/discard`)
      .set('X-Action-Reason', encodeURIComponent('The export it names was deleted'))
      .expect(200);
    expect(done.body).toMatchObject({ status: 'discarded' });
    const [a] = await h.db.sql<
      { reason: string }[]
    >`SELECT reason FROM audit_log WHERE action = 'job_failure.discard' AND entity_id = ${f!.id}`;
    expect(a!.reason).toBe('The export it names was deleted');
  });

  it('retries a job that really failed in its queue: back to waiting, row marked retried, audited job_failure.retry', async () => {
    const q = h.app.get<Queue>(MAINTENANCE_JOBS);
    const name = 'g26-test-job';
    const added = await q.add(name, { export_id: 'x1' }, { attempts: 1 });
    const worker = new Worker(
      q.name,
      (job) => (job.name === name ? Promise.reject(new TypeError('boom')) : Promise.resolve()),
      {
        connection: q.opts.connection,
        autorun: true,
      },
    );
    for (let i = 0; i < 100 && !(await added.isFailed()); i++)
      await new Promise((r) => setTimeout(r, 50));
    await worker.close();
    expect(await (await q.getJob(added.id!))!.isFailed()).toBe(true);
    const [f] = await h.db.sql<{ id: string }[]>`
      INSERT INTO job_failures (queue, job_name, job_id, attempts, error_class, object_ref)
      VALUES ('maintenance', ${name}, ${added.id!}, 1, 'TypeError', '{"export_id":"x1"}') RETURNING id`;
    await h.db
      .sql`INSERT INTO settings (key, value, description) VALUES ('features.admin_job_failures', '{"enabled":true}', 'test')
                   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
    const res = await request(h.app.getHttpServer())
      .post(`/api/v1/admin/ops/job-failures/${f!.id}/retry`)
      .set('Origin', ADMIN_ORIGIN)
      .set('Cookie', ops)
      .set('X-Action-Reason', encodeURIComponent('Valkey blip, safe to run again'))
      .expect(200);
    expect(res.body).toMatchObject({ status: 'retried' });
    expect(await (await q.getJob(added.id!))!.isFailed()).toBe(false);
    const [a] = await h.db.sql<
      { reason: string }[]
    >`SELECT reason FROM audit_log WHERE action = 'job_failure.retry' AND entity_id = ${f!.id}`;
    expect(a!.reason).toBe('Valkey blip, safe to run again');
    await (await q.getJob(added.id!))?.remove();
  });

  it('never answers with a key value', async () => {
    const keys = Object.entries(process.env)
      .filter(([k, v]) => /(_API_KEY|_SECRET|_TOKEN)$/.test(k) && v && v.length >= 8)
      .map(([, v]) => v!);
    for (const path of ['/ai/spend', '/ops/queues', '/ai/settings']) {
      const body = JSON.stringify((await get(superAdmin, path).expect(200)).body);
      for (const k of keys) expect(body.includes(k)).toBe(false);
    }
  });
});

describe('AHS health read (AHS-P11.3)', () => {
  it('counts geometry jobs, part_model runs and the envelope, to ops and super admin only', async () => {
    const [u] = await h.db.sql<
      { id: string }[]
    >`INSERT INTO users (phone) VALUES ('+919000025101') RETURNING id`;
    const [plan] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_plans (owner_user_id, title, current_version)
      VALUES (${u!.id}, 'Health plan', 1) RETURNING id`;
    await h.db.sql`
      INSERT INTO home_plan_versions (plan_id, version, scene, findings, errors, warnings, status, created_by)
      VALUES (${plan!.id}, 1, '{}'::jsonb, '[]'::jsonb, 0, 0, 'user_edited', ${u!.id})`;
    const job = (
      status: string,
      code: string | null,
      wall: number | null,
      ago: string,
      version = 'manifold-test-1',
    ) => h.db.sql`
      INSERT INTO geometry_jobs (plan_id, plan_version, object_id, requested_by, spec_hash, executor_id,
                                 executor_version, compiler_version, limits, status, error_code, wall_ms,
                                 created_at, started_at)
      VALUES (${plan!.id}, 1, 'table_1', ${u!.id}, ${'c'.repeat(64)}, 'manifold', ${version}, 'c1',
              '{}'::jsonb, ${status}, ${code}, ${wall}, now() - ${ago}::interval,
              CASE WHEN ${status} = 'queued' THEN NULL ELSE now() - ${ago}::interval + interval '2 seconds' END)`;
    await job('done', null, 100, '10 minutes');
    await job('done', null, 300, '20 minutes');
    await job('failed', 'TIMED_OUT', 1000, '30 minutes');
    await job('failed', 'GEOMETRY_FAILED', 50, '3 hours', 'manifold-test-0');
    await job('queued', null, null, '1 minute');
    const [run] = await h.db.sql<{ id: string }[]>`
      INSERT INTO ai_runs (user_id, capability, status, prompt_version, input_hash, consent_version, data_left_india, cost_paise, credits_charged)
      VALUES (${u!.id}, 'part_model', 'failed', 'p1', ${'d'.repeat(64)}, 'v1', true, 40, 0)
      RETURNING id`;
    await h.db.sql`
      INSERT INTO ai_runs (user_id, capability, status, prompt_version, input_hash, consent_version, data_left_india, cost_paise, credits_charged)
      VALUES (${u!.id}, 'part_model', 'done', 'p1', ${'e'.repeat(64)}, 'v1', true, 60, 0)`;
    await h.db.sql`
      INSERT INTO ai_run_events (run_id, step, started_at, finished_at, outcome, latency_ms, detail)
      VALUES (${run!.id}, 'repair', now(), now(), 'failed', 0, '{}'::jsonb)`;

    const res = await get(ops, '/ops/geometry').expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const g = AdminGeometryHealth.parse(res.body);
    expect(g.windows.map((w) => w.window)).toEqual(['1h', '24h']);
    expect(g.windows[0]).toEqual({
      window: '1h',
      queued: 1,
      running: 0,
      done: 2,
      failed: 1,
      cancelled: 0,
      timed_out: 1,
      failure_rate: 0.3333,
      p95_wall_ms: 1000,
      p95_queue_wait_ms: 2000,
    });
    expect(g.windows[1]).toMatchObject({ failed: 2, done: 2, failure_rate: 0.5 });
    expect(g.error_codes_24h).toEqual([
      { error_code: 'GEOMETRY_FAILED', n: 1 },
      { error_code: 'TIMED_OUT', n: 1 },
    ]);
    expect(g.executors_24h).toEqual([
      { executor_id: 'manifold', executor_version: 'manifold-test-1', runs: 4 },
      { executor_id: 'manifold', executor_version: 'manifold-test-0', runs: 1 },
    ]);
    expect(g.part_model_month).toEqual({ runs: 2, failed: 1, repair_events: 1 });
    expect(g.envelope.spent_paise).toBeGreaterThanOrEqual(100);
    // Counts only: no plan, member or job id in the answer.
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(plan!.id);
    expect(text).not.toContain(u!.id);
    expect(text).not.toContain('table_1');

    // The staff SQL file runs against the same schema (read-only session) without an error.
    const file = readFileSync(join(__dirname, '../../../docs/runbooks/sql/ahs-health.sql'), 'utf8');
    const out = (await h.db.sql.begin(async (tx) => {
      await tx.unsafe('SET TRANSACTION READ ONLY');
      return tx.unsafe(file).simple();
    })) as unknown as unknown[][];
    // Six statements, six result sets (a multi-statement simple query).
    expect(out).toHaveLength(6);

    await get(superAdmin, '/ops/geometry').expect(200);
    await get(support, '/ops/geometry').expect(403);
    const member = await memberFactory(h, '9872')('Asha Health', 'homeowner');
    await request(h.app.getHttpServer())
      .get('/api/v1/admin/ops/geometry')
      .set(bearer(member.token))
      .expect(401);
  });
});

describe('provider check (G-25 gap)', () => {
  const post = (cookie: string, path: string) =>
    request(h.app.getHttpServer())
      .post(`/api/v1/admin${path}`)
      .set('Origin', ADMIN_ORIGIN)
      .set('Cookie', cookie)
      .set('X-Action-Reason', encodeURIComponent('Provider check after an outage'));
  it('checks a registered adapter once a minute, audits it, and refuses support and unknown names', async () => {
    const first = AdminProviderHealth.parse(
      (await post(ops, '/ai/providers/fake/health').expect(200)).body,
    );
    expect(first).toMatchObject({ provider: 'fake', ok: true, cached: false });
    const again = AdminProviderHealth.parse(
      (await post(ops, '/ai/providers/fake/health').expect(200)).body,
    );
    expect(again.cached).toBe(true);
    const rows = await h.db.sql<{ after: { provider: string } }[]>`
      SELECT after FROM audit_log WHERE action = 'ai.provider_health'`;
    // The reused answer writes no second row: only a real check is recorded.
    expect(rows.map((r) => r.after.provider)).toEqual(['fake']);
    await post(support, '/ai/providers/fake/health').expect(403);
    await post(ops, '/ai/providers/nobody/health').expect(404);
    await post(ops, '/ai/providers/Bad%20Name/health').expect(404);
  });
});
