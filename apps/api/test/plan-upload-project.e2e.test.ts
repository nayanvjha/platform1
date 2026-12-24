import {
  HomeProjectDetail,
  OUTPUT_LEVEL_NOT_SCALED_LABEL,
  PlanDetail,
  PlanTrashList,
  PlanVersionList,
} from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * PS-06 (FR-3, AC-4, section 13): an uploaded plan is saved into the member's own home project.
 * With `mvx_plan_upload_in_project` on, `source: "upload"` records version 1 as an `import`;
 * off, the field is accepted and ignored. A body without the new field (older clients) still
 * works, and a person who is not in the project cannot add a plan to it or read the plan.
 * TEST FIXTURES only.
 */
let h: Harness;
let owner: string;
let stranger: string;
let studioBefore: unknown;
const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const flags = (on: boolean) =>
  setting('features.flags', {
    overrides: { spatial_capture: true, plan_input: true, mvx_plan_upload_in_project: on },
  });

const uploaded = () =>
  applyPlanCommand(createBlankPlan('TEST uploaded plan'), {
    type: 'set_underlay',
    underlay: {
      file_name: 'TEST-plan.png',
      width_px: 1_000,
      height_px: 800,
      mm_per_px: 10,
      calibrated: false,
      opacity: 0.5,
    },
  });

async function project(token: string, name: string): Promise<string> {
  const res = await request(server())
    .post('/api/v1/home-projects')
    .set(bearer(token))
    .send({ name });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return HomeProjectDetail.parse(res.body).id;
}
const create = (token: string, body: Record<string, unknown>) =>
  request(server()).post('/api/v1/plans').set(bearer(token)).send(body);
const firstVersion = async (id: string) => {
  const res = await request(server()).get(`/api/v1/plans/${id}/versions`).set(bearer(owner));
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const items = PlanVersionList.parse(res.body).items;
  return items.find((v) => v.version === 1)!;
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  const [row] = await h.db.sql<{ value: unknown }[]>`
    SELECT value FROM settings WHERE key = 'features.plan_studio'`;
  studioBefore = row?.value ?? { enabled: false };
  await setting('features.plan_studio', { enabled: true });
  const member = memberFactory(h, '92306');
  owner = (await member('TEST Upload Owner', 'homeowner')).token;
  stranger = (await member('TEST Upload Stranger', 'homeowner')).token;
});

afterAll(async () => {
  if (h) {
    await setting('features.flags', { overrides: {} });
    await setting('features.plan_studio', studioBefore);
  }
  await h?.close();
});

describe('PS-06 upload a plan into a home project', () => {
  it('switch on: the plan joins the chosen project and version 1 is an import', async () => {
    await flags(true);
    const pid = await project(owner, 'TEST Flat 4B');
    const res = await create(owner, { scene: uploaded(), project_id: pid, source: 'upload' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const plan = PlanDetail.parse(res.body);
    expect(plan.project_id).toBe(pid);
    expect(plan.current_version).toBe(1);
    const v1 = await firstVersion(plan.id);
    expect(v1.kind).toBe('import');
    expect(v1.note).toBe('Uploaded plan');
    const hub = await request(server()).get(`/api/v1/home-projects/${pid}`).set(bearer(owner));
    expect(HomeProjectDetail.parse(hub.body).plans.map((p) => p.id)).toContain(plan.id);
  });

  it('switch off: source is accepted and ignored; an older body without it still works', async () => {
    await flags(false);
    const pid = await project(owner, 'TEST Flat 4C');
    const withSource = await create(owner, {
      scene: uploaded(),
      project_id: pid,
      source: 'upload',
    });
    expect(withSource.status, JSON.stringify(withSource.body)).toBe(201);
    expect((await firstVersion(withSource.body.id)).kind).toBe('save');
    const older = await create(owner, { scene: uploaded(), project_id: pid });
    expect(older.status, JSON.stringify(older.body)).toBe(201);
    expect((await firstVersion(older.body.id)).kind).toBe('save');
  });

  it('a person outside the project cannot add a plan to it or open the plan', async () => {
    await flags(true);
    const pid = await project(owner, 'TEST Flat 4D');
    const denied = await create(stranger, {
      scene: uploaded(),
      project_id: pid,
      source: 'upload',
    });
    expect([403, 404]).toContain(denied.status);
    const mine = await create(owner, { scene: uploaded(), project_id: pid, source: 'upload' });
    expect(mine.status).toBe(201);
    const read = await request(server()).get(`/api/v1/plans/${mine.body.id}`).set(bearer(stranger));
    expect([403, 404]).toContain(read.status);
  });

  it('a non-member cannot read the plan or the original file, 2 of 2 (AC-4)', async () => {
    await flags(true);
    const pid = await project(owner, 'TEST Flat 4G');
    const made = await create(owner, { scene: uploaded(), project_id: pid, source: 'upload' });
    expect(made.status).toBe(201);
    const [me] = await h.db.sql<{ id: string }[]>`
      SELECT owner_user_id AS id FROM home_projects WHERE id = ${pid}`;
    const fileId = randomUUID();
    await h.db.sql`
      INSERT INTO files (id, owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                         moderation_status, exif_stripped, upload_completed_at, variants)
      VALUES (${fileId}, ${me!.id}, 'plan_input', ${`files/${fileId}/d.jpg`}, 'image/jpeg', 10,
              'clean', 'not_applicable', true, now(),
              ${JSON.stringify({ display: `files/${fileId}/d.jpg`, thumb: `files/${fileId}/d.jpg` })}::jsonb)`;
    const get = (token: string, path: string) =>
      request(server()).get(`/api/v1${path}`).set(bearer(token));
    // The owner can read both, so the refusals below are about who is asking.
    await get(owner, `/plans/${made.body.id}`).expect(200);
    await get(owner, `/files/${fileId}/link?variant=display`).expect(200);
    // 404, not 403: a stranger is not told that the thing exists.
    await get(stranger, `/plans/${made.body.id}`).expect(404);
    await get(stranger, `/files/${fileId}`).expect(404);
    await get(stranger, `/files/${fileId}/link?variant=display`).expect(404);
  });

  it('labels a plan only when asked, and says when its sizes are not measured (PS-05)', async () => {
    await flags(true);
    const pid = await project(owner, 'TEST Flat 4F');
    await create(owner, { scene: uploaded(), project_id: pid, source: 'upload' });
    const hub = (query: string) =>
      request(server()).get(`/api/v1/home-projects/${pid}${query}`).set(bearer(owner));
    // An installed app does not ask: the key must not reach its strict reader.
    expect((await hub('')).body.plans[0]).not.toHaveProperty('plan_label');
    const asked = await hub('?include=plan_label');
    expect(HomeProjectDetail.parse(asked.body).plans[0]!.plan_label).toBe(
      OUTPUT_LEVEL_NOT_SCALED_LABEL,
    );
    // A stored scene that no longer parses loses its label, never the whole project.
    // Saved versions are frozen, so a newer one is added, as a newer release would write it.
    await h.db.sql`
      INSERT INTO home_plan_versions
      SELECT (jsonb_populate_record(v, jsonb_build_object(
               'version', v.version + 1, 'scene', '{}'::jsonb))).*
        FROM home_plan_versions v
        JOIN home_plans p ON p.id = v.plan_id AND p.current_version = v.version
       WHERE p.project_id = ${pid}`;
    await h.db.sql`UPDATE home_plans SET current_version = current_version + 1
      WHERE project_id = ${pid}`;
    const broken = await hub('?include=plan_label');
    expect(broken.status).toBe(200);
    expect(broken.body.plans[0]).not.toHaveProperty('plan_label');
    await flags(false);
    expect((await hub('?include=plan_label')).body.plans[0]).not.toHaveProperty('plan_label');
  });

  it('an unknown source is refused', async () => {
    await flags(true);
    const res = await create(owner, { scene: uploaded(), source: 'scan' });
    expect(res.status).toBe(400);
  });

  it('trash: a deleted plan is listed for 30 days and the owner restores it (FR-8)', async () => {
    await flags(true);
    const pid = await project(owner, 'TEST Flat 4E');
    const made = await create(owner, { scene: uploaded(), project_id: pid, source: 'upload' });
    const id = made.body.id as string;
    await request(server()).delete(`/api/v1/plans/${id}`).set(bearer(owner)).expect(204);
    const trash = await request(server())
      .get(`/api/v1/plans/trash?project_id=${pid}`)
      .set(bearer(owner));
    expect(trash.status, JSON.stringify(trash.body)).toBe(200);
    const items = PlanTrashList.parse(trash.body).items;
    expect(items.map((p) => p.id)).toEqual([id]);
    expect(Date.parse(items[0]!.restore_until) - Date.parse(items[0]!.deleted_at)).toBe(
      30 * 86_400_000,
    );
    // Someone else cannot restore it.
    await request(server()).post(`/api/v1/plans/${id}/restore`).set(bearer(stranger)).expect(404);
    const back = await request(server()).post(`/api/v1/plans/${id}/restore`).set(bearer(owner));
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(PlanDetail.parse(back.body).project_id).toBe(pid);
    await request(server()).get(`/api/v1/plans/${id}`).set(bearer(owner)).expect(200);
    const after = await request(server())
      .get(`/api/v1/plans/trash?project_id=${pid}`)
      .set(bearer(owner));
    expect(PlanTrashList.parse(after.body).items).toEqual([]);
  });

  it('trash: switch off, the routes answer 404', async () => {
    await flags(false);
    await request(server()).get('/api/v1/plans/trash').set(bearer(owner)).expect(404);
  });
});
