import { randomUUID } from 'node:crypto';
import {
  CLIENT_FEATURE,
  ErrorEnvelope,
  HEADER,
  PlanDetail,
  PlanReviewSummary,
  SITE_CORRECTION_OWNER_WARNING,
  SiteCorrectionPreview,
  SiteCorrectionsApplied,
  SiteVisitDetail,
  SiteVisitSubmitted,
  SiteVisitSummary,
  type PlanScene,
} from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan, insideFaceWallLengths } from '@tatva/design';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * PS-03 part 2: inside-face site readings, like-for-like comparison and owner-applied corrections
 * behind `features.mvx_plan_site_inside_face` (which needs the counsel-gated
 * `features.plan_site_visit`). The new response keys go only to a client that lists `site_basis`.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let ho: { token: string; userId: string };
let pro: { token: string; userId: string; proId: string };
let other: { token: string; userId: string; proId: string };
const server = () => h.app.getHttpServer();
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const NEW = { [HEADER.clientFeatures]: CLIENT_FEATURE.siteBasis };
const as = (t: string, headers: Record<string, string> = {}) => ({
  get: (p: string) => request(server()).get(p).set(bearer(t)).set(headers),
  post: (p: string, b: object = {}) =>
    request(server())
      .post(p)
      .set(bearer(t))
      .set(headers)
      .set('Idempotency-Key', randomUUID())
      .send(b),
  put: (p: string, b: object) => request(server()).put(p).set(bearer(t)).set(headers).send(b),
});
const setFlag = (key: string, value: unknown) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify(value)}::jsonb WHERE key = ${key}`;
const INSIDE = 'features.mvx_plan_site_inside_face';

function box(): PlanScene {
  return applyPlanCommand(createBlankPlan('Site home'), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_500,
    name: 'Bedroom',
    room_type: 'bedroom',
  });
}

async function photo(owner: string): Promise<string> {
  const [f] = await h.db.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, upload_completed_at, exif_stripped)
    VALUES (${owner}, 'site_photo'::file_purpose, ${`incoming/${randomUUID()}`}, 'image/jpeg', 10, now(), true)
    RETURNING id`;
  return f!.id;
}

/** A reviewed plan with a requested visit by `pro` of version 1. */
async function visitPlan(): Promise<{ plan: PlanDetail; visit: SiteVisitSummary }> {
  const plan = PlanDetail.parse(
    (await as(ho.token).post('/api/v1/plans', { scene: box() }).expect(201)).body,
  );
  const r = PlanReviewSummary.parse(
    (
      await as(ho.token)
        .post(`/api/v1/plans/${plan.id}/reviews`, {
          professional_id: pro.proId,
          version: 1,
          scope: ['layout'],
        })
        .expect(201)
    ).body,
  );
  await as(pro.token)
    .post(`/api/v1/plan-reviews/${r.id}/submit`, {
      outcome: 'no_concerns',
      summary: 'Fine.',
      confirm: true,
    })
    .expect(200);
  const visit = SiteVisitSummary.parse(
    (
      await as(ho.token)
        .post(`/api/v1/plans/${plan.id}/site-visits`, { professional_id: pro.proId, version: 1 })
        .expect(201)
    ).body,
  );
  return { plan, visit };
}

/**
 * Submits: wall 0 read inside face `off0Mm` longer (exact unless given), wall 1 inside face `offMm` longer, walls 2 and 3 as an
 * older app (centre to centre, exact).
 */
async function measureAndSubmit(visitId: string, offMm: number, off0Mm = 0) {
  const detail = SiteVisitDetail.parse(
    (await as(pro.token, NEW).get(`/api/v1/site-visits/${visitId}`).expect(200)).body,
  );
  const walls = detail.walls;
  const side = (i: number) => walls[i]!.room_options![0]!;
  const measurements = [
    {
      element_id: walls[0]!.wall_id,
      measured_mm: side(0).inside_mm + off0Mm,
      basis: 'inside_face',
      room_id: side(0).room_id,
      photo_file_ids: [await photo(pro.userId)],
    },
    {
      element_id: walls[1]!.wall_id,
      measured_mm: side(1).inside_mm + offMm,
      basis: 'inside_face',
      room_id: side(1).room_id,
      photo_file_ids: [await photo(pro.userId)],
    },
    ...[2, 3].map((i) => ({
      element_id: walls[i]!.wall_id,
      measured_mm: walls[i]!.drawn_mm,
      photo_file_ids: [] as string[],
    })),
  ];
  for (const m of measurements.slice(2)) m.photo_file_ids.push(await photo(pro.userId));
  await as(pro.token, NEW)
    .put(`/api/v1/site-visits/${visitId}/measurements`, { measurements })
    .expect(200);
  const done = SiteVisitSubmitted.parse(
    (
      await as(pro.token, NEW)
        .post(`/api/v1/site-visits/${visitId}/submit`, { confirm: true })
        .expect(200)
    ).body,
  );
  return { detail, done, wall1: walls[1]!, room1: side(1) };
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 15 });
  k = conversationKit(h, '9763');
  ho = await k.homeowner('Kavya Iyer', 'homeowner');
  pro = await k.verifiedPro('Rohan Mehta');
  other = await k.verifiedPro('Other Visitor');
  await h.valkey.flushdb();
  await setFlag('features.plan_studio', { enabled: true });
  await setFlag('features.plan_review', { enabled: true });
  await setFlag('features.plan_site_visit', { enabled: true });
  await setFlag(INSIDE, { enabled: true });
  await setFlag('plan_site_visit.eligibility', {
    policy: 'reviewer',
    reviewer_policy: 'verified_with_checked_registration',
  });
  await h.db.sql`UPDATE professionals SET coa_registration_no = 'CA/2011/7', coa_checked_at = now()
                  WHERE id IN (${pro.proId}, ${other.proId})`;
  await k.enquire(ho.token, pro.proId);
  await setFlag('limits.plan_review', {
    open_requests_per_plan: 3,
    requests_per_owner_per_day: 100,
    comments_per_review: 200,
    request_expiry_days: 14,
    review_expiry_days: 365,
  });
});
afterAll(async () => {
  for (const key of ['features.plan_review', 'features.plan_site_visit', INSIDE])
    await setFlag(key, { enabled: false });
  await h?.close();
});

describe('site visit inside-face readings (PS-03 FR-1 to FR-3, FR-9)', () => {
  it('sends the new keys only to a client that lists site_basis, and only while switched on', async () => {
    const { visit } = await visitPlan();
    const plain = (await as(pro.token).get(`/api/v1/site-visits/${visit.id}`).expect(200)).body;
    expect(plain).not.toHaveProperty('measurement_basis_supported');
    expect(Object.keys(plain.walls[0])).toEqual([
      'wall_id',
      'level_id',
      'level_name',
      'rooms',
      'drawn_mm',
    ]);
    const fresh = SiteVisitDetail.parse(
      (await as(pro.token, NEW).get(`/api/v1/site-visits/${visit.id}`).expect(200)).body,
    );
    expect(fresh.measurement_basis_supported).toBe(true);
    expect(fresh.walls[0]!.room_options).toHaveLength(1);
    expect(fresh.walls[0]!.room_options![0]!.name).toBe('Bedroom');
    expect(fresh.walls[0]!.open_wall).toBe(false);
    // Inside face is shorter than the centre line by the end walls' half thicknesses.
    expect(fresh.walls[0]!.room_options![0]!.inside_mm).toBeLessThan(fresh.walls[0]!.drawn_mm);
    await setFlag(INSIDE, { enabled: false });
    const off = (await as(pro.token, NEW).get(`/api/v1/site-visits/${visit.id}`).expect(200)).body;
    expect(off).not.toHaveProperty('measurement_basis_supported');
    expect(off.walls[0]).not.toHaveProperty('room_options');
    await setFlag(INSIDE, { enabled: true });
  });

  it('says where each wall stands only to a client that lists site_sketch', async () => {
    const { visit } = await visitPlan();
    const read = async (features: string) =>
      SiteVisitDetail.parse(
        (
          await as(pro.token, { [HEADER.clientFeatures]: features })
            .get(`/api/v1/site-visits/${visit.id}`)
            .expect(200)
        ).body,
      );
    // Installed apps list site_basis and parse a wall strictly without the new key.
    for (const w of (await read(CLIENT_FEATURE.siteBasis)).walls)
      expect(w).not.toHaveProperty('line');
    const drawn = await read(`${CLIENT_FEATURE.siteBasis},${CLIENT_FEATURE.siteSketch}`);
    for (const w of drawn.walls) {
      const { ax_mm, ay_mm, bx_mm, by_mm } = w.line!;
      expect(Math.round(Math.hypot(bx_mm - ax_mm, by_mm - ay_mm))).toBe(w.drawn_mm);
    }
  });

  it('accepts an older app payload, and refuses an inside-face reading of a room the wall does not bound', async () => {
    const { visit } = await visitPlan();
    const detail = SiteVisitDetail.parse(
      (await as(pro.token).get(`/api/v1/site-visits/${visit.id}`).expect(200)).body,
    );
    const wall = detail.walls[0]!;
    const legacy = await as(pro.token)
      .put(`/api/v1/site-visits/${visit.id}/measurements`, {
        measurements: [{ element_id: wall.wall_id, measured_mm: 4_000, photo_file_ids: [] }],
      })
      .expect(200);
    expect(Object.keys(legacy.body.measurements[0])).not.toContain('basis');
    const wrongRoom = await as(pro.token, NEW).put(`/api/v1/site-visits/${visit.id}/measurements`, {
      measurements: [
        {
          element_id: wall.wall_id,
          measured_mm: 4_000,
          basis: 'inside_face',
          room_id: 'no-such-room',
          photo_file_ids: [],
        },
      ],
    });
    expect(codeOf(wrongRoom.body)).toBe('PLAN_SITE_MEASUREMENT_INVALID');
    const noRoom = await as(pro.token, NEW).put(`/api/v1/site-visits/${visit.id}/measurements`, {
      measurements: [
        { element_id: wall.wall_id, measured_mm: 4_000, basis: 'inside_face', photo_file_ids: [] },
      ],
    });
    expect(noRoom.status).toBe(400);
  });

  it('judges a true inside-face reading in tolerance: verified, never moved (FR-2, FR-5)', async () => {
    const { visit } = await visitPlan();
    const { done } = await measureAndSubmit(visit.id, 40);
    // Walls 0, 2 and 3 in tolerance; under the centre-line comparison wall 0 would be out by the
    // end walls' thickness.
    expect(done).toMatchObject({ result_version: 2, verified_count: 3, outside_count: 1 });
    expect(done.differences[0]).toMatchObject({ difference_mm: 40, basis: 'inside_face' });
    expect(done.differences.find((d) => d.basis === 'centre_line_legacy')).toBeTruthy();
  });
});

describe('site corrections (PS-03 FR-4, FR-6, FR-7)', () => {
  it('previews read only, applies one new version for the owner, refuses others and a stale plan', async () => {
    const { plan, visit } = await visitPlan();
    const { wall1, room1 } = await measureAndSubmit(visit.id, 40);

    // 404 while the switch is off.
    await setFlag(INSIDE, { enabled: false });
    await as(ho.token).post(`/api/v1/site-visits/${visit.id}/corrections/preview`).expect(404);
    await setFlag(INSIDE, { enabled: true });

    const preview = SiteCorrectionPreview.parse(
      (await as(ho.token).post(`/api/v1/site-visits/${visit.id}/corrections/preview`).expect(200))
        .body,
    );
    expect(preview).toMatchObject({
      measured_version: 1,
      result_version: 2,
      current_version: 2,
      stale: false,
      can_apply: true,
      owner_warning: SITE_CORRECTION_OWNER_WARNING,
    });
    expect(preview.proposals).toHaveLength(1);
    const [p] = preview.proposals;
    expect(p).toMatchObject({
      id: `${wall1.wall_id}@${room1.room_id}`,
      outcome: 'apply_side_move',
      delta_mm: 40,
      room_name: 'Bedroom',
    });
    expect(p!.words).toContain('40 mm longer');
    // Preview is read only: still version 2.
    expect(
      PlanDetail.parse((await as(ho.token).get(`/api/v1/plans/${plan.id}`).expect(200)).body)
        .current_version,
    ).toBe(2);
    // The visitor may read it but not apply; another professional gets 404.
    const asVisitor = SiteCorrectionPreview.parse(
      (await as(pro.token).post(`/api/v1/site-visits/${visit.id}/corrections/preview`).expect(200))
        .body,
    );
    expect(asVisitor.can_apply).toBe(false);
    await as(other.token).post(`/api/v1/site-visits/${visit.id}/corrections/preview`).expect(404);

    const body = { visit_id: visit.id, proposal_ids: [p!.id], confirm: true };
    // FR-7: no confirm, no apply.
    await as(ho.token)
      .post(`/api/v1/plans/${plan.id}/site-corrections/apply`, { ...body, confirm: undefined })
      .expect(400);
    // AC-4: a plan member who is not the owner gets 403 (3 of 3: viewer, commenter, editor).
    for (const role of ['viewer', 'commenter', 'editor']) {
      const member = await k.homeowner(`Member ${role}`, 'homeowner');
      await h.db.sql`INSERT INTO plan_members (plan_id, user_id, role, status, invited_by)
                     VALUES (${plan.id}, ${member.userId}, ${role}, 'active', ${ho.userId})`;
      const refused = await as(member.token).post(
        `/api/v1/plans/${plan.id}/site-corrections/apply`,
        body,
      );
      expect(refused.status).toBe(403);
    }
    // A stranger (the visitor is not a plan member) gets 404.
    await as(pro.token).post(`/api/v1/plans/${plan.id}/site-corrections/apply`, body).expect(404);

    const applied = SiteCorrectionsApplied.parse(
      (await as(ho.token).post(`/api/v1/plans/${plan.id}/site-corrections/apply`, body).expect(200))
        .body,
    );
    expect(applied.version).toBe(3);
    expect(applied.note).toMatch(/^Corrected from site visit by Rohan Mehta, /);
    const v3 = PlanDetail.parse(
      (await as(ho.token).get(`/api/v1/plans/${plan.id}`).expect(200)).body,
    );
    expect(v3.current_version).toBe(3);
    // AC-3: no wall becomes site_verified through a correction.
    expect(v3.scene.walls.filter((w) => w.length.source === 'site_verified')).toHaveLength(0);
    // AC-6: the corrected wall's inside-face length is within 1 mm of the reading.
    const got = insideFaceWallLengths(v3.scene).get(wall1.wall_id)!.get(room1.room_id)!;
    expect(Math.abs(got - (room1.inside_mm + 40))).toBeLessThanOrEqual(1);
    const [row] = await h.db.sql<{ note: string; n: number }[]>`
      SELECT (SELECT note FROM home_plan_versions WHERE plan_id = ${plan.id} AND version = 3) AS note,
             (SELECT count(*)::int FROM home_plan_versions WHERE plan_id = ${plan.id}) AS n`;
    expect(row).toMatchObject({ note: applied.note, n: 3 });

    // What was applied is no longer listed as still to do, and cannot be applied twice.
    const after = SiteCorrectionPreview.parse(
      (await as(ho.token).post(`/api/v1/site-visits/${visit.id}/corrections/preview`).expect(200))
        .body,
    );
    expect(after).toMatchObject({ current_version: 3, stale: false, proposals: [] });
    const twice = await as(ho.token).post(`/api/v1/plans/${plan.id}/site-corrections/apply`, body);
    expect(codeOf(twice.body)).toBe('PLAN_SITE_STATE');
  });

  it('applies one correction after another; an edit in between makes the visit stale (AC-4)', async () => {
    const { plan, visit } = await visitPlan();
    await measureAndSubmit(visit.id, 40, 60);
    const preview = async () =>
      SiteCorrectionPreview.parse(
        (await as(ho.token).post(`/api/v1/site-visits/${visit.id}/corrections/preview`).expect(200))
          .body,
      );
    const apply = (id: string) =>
      as(ho.token).post(`/api/v1/plans/${plan.id}/site-corrections/apply`, {
        visit_id: visit.id,
        proposal_ids: [id],
        confirm: true,
      });
    const first = await preview();
    expect(first.proposals.map((p) => p.outcome)).toEqual(['apply_side_move', 'apply_side_move']);
    expect((await apply(first.proposals[0]!.id)).status).toBe(200);
    const second = await preview();
    expect(second).toMatchObject({ current_version: 3, stale: false });
    expect(second.proposals.map((p) => p.id)).toEqual([first.proposals[1]!.id]);

    // The owner changes the plan: the correction left is told, not applied.
    const now = PlanDetail.parse(
      (await as(ho.token).get(`/api/v1/plans/${plan.id}`).expect(200)).body,
    );
    await as(ho.token)
      .put(`/api/v1/plans/${plan.id}`, { base_version: 3, scene: now.scene })
      .expect(200);
    const third = await preview();
    expect(third).toMatchObject({ current_version: 4, stale: true });
    expect(third.proposals).toHaveLength(1);
    expect(codeOf((await apply(third.proposals[0]!.id)).body)).toBe('PLAN_SITE_VERSION_STALE');
  });
});
