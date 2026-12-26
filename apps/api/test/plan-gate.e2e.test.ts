import { randomUUID } from 'node:crypto';
import {
  DrawingIssue,
  ErrorEnvelope,
  HomeProjectDetail,
  PlanDetail,
  PlanReviewSummary,
  SiteVisitDetail,
  SiteVisitSummary,
} from '@tatva/contracts';
import { DESIGN_APPROVAL_WORDING_VERSION } from '@tatva/core';
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PS-05 (FR-1, PS-Q4): every transition through the real API. Each one answers 409 for a version
 * whose scene has an error while its stored counts still say none (stale findings), and succeeds
 * once the scene is sound. Removing any one gate call fails its own test.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let ho: { token: string; userId: string };
let pro: { token: string; userId: string; proId: string };
let projectId: string;
let conversationId: string;
const server = () => h.app.getHttpServer();
const as = (t: string) => ({
  get: (p: string) => request(server()).get(p).set(bearer(t)),
  post: (p: string, b: object = {}, key: string = randomUUID()) =>
    request(server()).post(p).set(bearer(t)).set('Idempotency-Key', key).send(b),
  put: (p: string, b: object) => request(server()).put(p).set(bearer(t)).send(b),
});
const setFlag = (key: string, value: unknown) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify(value)}::jsonb WHERE key = ${key}`;

const room = applyPlanCommand(createBlankPlan('Gate home'), {
  type: 'add_rect_room',
  x_mm: 0,
  y_mm: 0,
  w_mm: 4_000,
  h_mm: 3_500,
  name: 'Bedroom',
  room_type: 'bedroom',
});
const broken = applyPlanCommand(room, { type: 'remove_wall', id: room.walls[0]!.id });

/** Swaps the stored scene (only a test database can), runs, and puts the sound one back. */
async function withError<T>(planId: string, version: number, run: () => Promise<T>): Promise<T> {
  const [kept] = await h.db.sql<{ scene: unknown }[]>`
    SELECT scene FROM home_plan_versions WHERE plan_id = ${planId} AND version = ${version}`;
  const put = async (scene: unknown) => {
    await h.db.sql`ALTER TABLE home_plan_versions DISABLE TRIGGER home_plan_versions_frozen_trg`;
    await h.db.sql`
      UPDATE home_plan_versions SET scene = ${JSON.stringify(scene)}::jsonb
       WHERE plan_id = ${planId} AND version = ${version}`;
    await h.db.sql`ALTER TABLE home_plan_versions ENABLE TRIGGER home_plan_versions_frozen_trg`;
  };
  await put(broken);
  try {
    return await run();
  } finally {
    await put(kept!.scene);
  }
}

function refused(res: { status: number; body: unknown }, transition: string) {
  expect(res.status).toBe(409);
  const e = ErrorEnvelope.parse(res.body).error;
  expect(e.code).toBe('PLAN_APPROVAL_NOT_READY');
  expect(e.details).toMatchObject({ reason: 'plan_has_errors', transition });
}

async function newPlan(extra: object = {}): Promise<PlanDetail> {
  return PlanDetail.parse(
    (
      await as(ho.token)
        .post('/api/v1/plans', { scene: room, ...extra })
        .expect(201)
    ).body,
  );
}
const ask = (planId: string, version: number, key?: string) =>
  as(ho.token).post(
    `/api/v1/plans/${planId}/reviews`,
    { professional_id: pro.proId, version, scope: ['layout'] },
    key,
  );
const answer = (reviewId: string, outcome: string) =>
  as(pro.token).post(`/api/v1/plan-reviews/${reviewId}/submit`, {
    outcome,
    summary: 'Seen.',
    confirm: true,
  });

/** A site verified version 2, the only kind that may be approved for execution. */
async function verifiedPlan(): Promise<string> {
  const plan = await newPlan();
  const r = PlanReviewSummary.parse((await ask(plan.id, 1).expect(201)).body);
  await answer(r.id, 'no_concerns').expect(200);
  const visit = SiteVisitSummary.parse(
    (
      await as(ho.token)
        .post(`/api/v1/plans/${plan.id}/site-visits`, { professional_id: pro.proId, version: 1 })
        .expect(201)
    ).body,
  );
  const detail = SiteVisitDetail.parse(
    (await as(pro.token).get(`/api/v1/site-visits/${visit.id}`).expect(200)).body,
  );
  const measurements = [];
  for (const w of detail.walls) {
    const [f] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, upload_completed_at, exif_stripped)
      VALUES (${pro.userId}, 'site_photo'::file_purpose, ${`incoming/${randomUUID()}`}, 'image/jpeg', 10, now(), true)
      RETURNING id`;
    measurements.push({ element_id: w.wall_id, measured_mm: w.drawn_mm, photo_file_ids: [f!.id] });
  }
  await as(pro.token)
    .put(`/api/v1/site-visits/${visit.id}/measurements`, { measurements })
    .expect(200);
  await as(pro.token).post(`/api/v1/site-visits/${visit.id}/submit`, { confirm: true }).expect(200);
  return plan.id;
}

const issue = (planId: string, purpose: string) =>
  as(ho.token).post(`/api/v1/plans/${planId}/issues`, {
    paper: 'A3',
    schedules: { doors: true, windows: true, furniture: false, materials: false },
    purpose,
  });
const decide = (kind: string, subject: string, version: number, decision: string) =>
  as(ho.token).post(`/api/v1/home-projects/${projectId}/approvals`, {
    subject_kind: kind,
    subject_id: subject,
    version,
    scope: 'design',
    decision,
    wording_version: DESIGN_APPROVAL_WORDING_VERSION,
  });
const approvalsOf = async (subject: string, decision: string) =>
  (await h.db.sql`SELECT 1 FROM approvals WHERE subject_id = ${subject} AND decision = ${decision}`)
    .length;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 13 });
  k = conversationKit(h, '9764');
  ho = await k.homeowner('Asha Rao', 'homeowner');
  pro = await k.verifiedPro('Meera Rao');
  await h.valkey.flushdb();
  for (const f of [
    'features.plan_studio',
    'features.plan_review',
    'features.plan_site_visit',
    'features.plan_execution_approval',
    'features.project_spine',
    'features.project_record',
    'features.mvx_plan_approval_gate',
  ])
    await setFlag(f, { enabled: true });
  await h.db.sql`UPDATE professionals SET coa_registration_no = 'CA/2010/1', coa_checked_at = now()
                  WHERE id = ${pro.proId}`;
  conversationId = (await k.enquire(ho.token, pro.proId)).conversation.id;
  await setFlag('limits.plan_review', {
    open_requests_per_plan: 3,
    requests_per_owner_per_day: 100,
    comments_per_review: 200,
    request_expiry_days: 14,
    review_expiry_days: 365,
  });
  projectId = HomeProjectDetail.parse(
    (await as(ho.token).post('/api/v1/home-projects', { name: 'Our flat' }).expect(201)).body,
  ).id;
}, 120_000);
afterAll(async () => {
  await setFlag('features.mvx_plan_approval_gate', { enabled: false });
  await h?.close();
});
beforeEach(async () => {
  const rl = await h.valkey.keys('rl:*');
  if (rl.length) await h.valkey.del(...rl);
});

describe('PS-05 approval gate on every transition', () => {
  it('review request: 409, then the same key succeeds and records once', async () => {
    const plan = await newPlan();
    const key = randomUUID();
    refused(await withError(plan.id, 1, () => ask(plan.id, 1, key)), 'review_request');
    await ask(plan.id, 1, key).expect(201);
    await ask(plan.id, 1, key).expect(201);
    const rows = await h.db.sql`SELECT 1 FROM plan_reviews WHERE plan_id = ${plan.id}`;
    expect(rows).toHaveLength(1);
  });

  it('switched off, the same error stops nothing; on again, it does (QA-09 AC-3)', async () => {
    const gate = 'features.mvx_plan_approval_gate';
    const [a, b] = [await newPlan(), await newPlan()];
    try {
      await setFlag(gate, { enabled: false });
      await withError(a.id, 1, () => ask(a.id, 1).expect(201));
    } finally {
      await setFlag(gate, { enabled: true });
    }
    refused(await withError(b.id, 1, () => ask(b.id, 1)), 'review_request');
  });

  it('review submit: a passing outcome is 409; concerns are never gated', async () => {
    const plan = await newPlan();
    const r = PlanReviewSummary.parse((await ask(plan.id, 1).expect(201)).body);
    refused(await withError(plan.id, 1, () => answer(r.id, 'no_concerns')), 'review_submit_ready');
    await answer(r.id, 'no_concerns').expect(200);
    const second = await newPlan();
    const r2 = PlanReviewSummary.parse((await ask(second.id, 1).expect(201)).body);
    await withError(second.id, 1, () => answer(r2.id, 'major_concerns').expect(200));
  });

  it('send to a professional: 409, then sent', async () => {
    const plan = await newPlan();
    const send = () =>
      as(ho.token)
        .post(`/api/v1/plans/${plan.id}/send`, { conversation_id: conversationId })
        .set('x-tatva-message-kinds', 'plan');
    refused(await withError(plan.id, 1, send), 'professional_send');
    await send().expect(201);
  });

  it('construction issue and execution approval: 409, then they pass', async () => {
    const planId = await verifiedPlan();
    // The issue route reads the status stored on the version, so it is stored as reviewed for it.
    const stored = async (status: string) => {
      await h.db.sql`ALTER TABLE home_plan_versions DISABLE TRIGGER home_plan_versions_frozen_trg`;
      await h.db.sql`UPDATE home_plan_versions SET status = ${status}
                      WHERE plan_id = ${planId} AND version = 2`;
      await h.db.sql`ALTER TABLE home_plan_versions ENABLE TRIGGER home_plan_versions_frozen_trg`;
    };
    await stored('professionally_reviewed');
    refused(await withError(planId, 2, () => issue(planId, 'construction')), 'construction_issue');
    DrawingIssue.parse((await issue(planId, 'construction').expect(201)).body);
    await stored('geometry_validated');
    const approve = () =>
      as(ho.token).post(`/api/v1/plans/${planId}/execution-approval/approve`, {
        version: 2,
        confirm: true,
      });
    refused(await withError(planId, 2, approve), 'execution_approval');
    await approve().expect(200);
  });

  it('plan version approval: 409, a decline passes, then approved once', async () => {
    const plan = await newPlan({ project_id: projectId });
    refused(
      await withError(plan.id, 1, () => decide('plan_version', plan.id, 1, 'approved')),
      'version_approval',
    );
    expect(await approvalsOf(plan.id, 'approved')).toBe(0);
    await withError(plan.id, 1, () => decide('plan_version', plan.id, 1, 'rejected').expect(201));
    await decide('plan_version', plan.id, 1, 'approved').expect(201);
    await decide('plan_version', plan.id, 1, 'approved');
    expect(await approvalsOf(plan.id, 'approved')).toBe(1);
  });

  it('drawing approval: 409, a decline passes, then approved', async () => {
    const plan = await newPlan({ project_id: projectId });
    const made = async () => {
      const i = DrawingIssue.parse((await issue(plan.id, 'information').expect(201)).body);
      await h.db.sql`UPDATE drawing_issues SET render_status = 'ready' WHERE id = ${i.id}`;
      return i.id;
    };
    const first = await made();
    refused(
      await withError(plan.id, 1, () => decide('drawing_issue', first, 1, 'approved')),
      'drawing_approval',
    );
    await decide('drawing_issue', first, 1, 'approved').expect(201);
    const second = await made();
    await withError(plan.id, 1, () => decide('drawing_issue', second, 1, 'rejected').expect(201));
  });

  it('never refuses withdraw, save or a reviewer’s decline on a plan with errors (AC-4)', async () => {
    const plan = await newPlan();
    const r = PlanReviewSummary.parse((await ask(plan.id, 1).expect(201)).body);
    // Withdraw while the stored plan has an error.
    await withError(plan.id, 1, () =>
      as(ho.token).post(`/api/v1/plans/${plan.id}/reviews/${r.id}/withdraw`).expect(200),
    );
    // Save a version that has the error: work is never lost to the gate.
    const saved = await as(ho.token).put(`/api/v1/plans/${plan.id}`, {
      base_version: 1,
      scene: broken,
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(PlanDetail.parse(saved.body).current_version).toBe(2);
    // The reviewer may always say no.
    const other = await newPlan();
    const r2 = PlanReviewSummary.parse((await ask(other.id, 1).expect(201)).body);
    await withError(other.id, 1, () =>
      as(pro.token)
        .post(`/api/v1/plan-reviews/${r2.id}/decline`, { reason: 'no_time' })
        .expect(200),
    );
  });
});
