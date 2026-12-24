import { randomUUID } from 'node:crypto';
import {
  ErrorEnvelope,
  HomeProjectDetail,
  ProjectAssetList,
  ProjectProgress,
  SpineProjectList,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * SMC-26 (S-17): `GET /home-projects/:id/progress` on the real AppModule. The counts equal the
 * records (AC-03) and the lists they link to; each follows its own list's switch and access rule;
 * nobody outside the project can read them; and no answer carries a price or a band (AC-06). Every
 * name, title and figure is a test fixture.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let owner: Member;
let viewer: Member;
let stranger: Member;
let pro: Member & { proId: string };
let projectId: string;
let emptyId: string;
let jobId: string;
let newerPlan: string;

const API = '/api/v1';
const as = (t: string) => ({
  get: (p: string) => request(h.app.getHttpServer()).get(`${API}${p}`).set(bearer(t)),
  post: (p: string, b: object = {}) =>
    request(h.app.getHttpServer()).post(`${API}${p}`).set(bearer(t)).send(b),
});
const setting = (key: string, on: boolean) =>
  h.db.sql`INSERT INTO settings (key, value, description)
           VALUES (${key}, ${JSON.stringify({ enabled: on })}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const progress = async (who: Member, id = projectId) =>
  ProjectProgress.parse(
    (await as(who.token).get(`/home-projects/${id}/progress`).expect(200)).body,
  );

async function join(who: Member, role: string) {
  const [u] = await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${who.userId}`;
  await as(owner.token)
    .post(`/home-projects/${projectId}/members`, { phone: u!.phone.slice(-10), role })
    .expect(201);
  const mine = SpineProjectList.parse((await as(who.token).get('/me/projects').expect(200)).body);
  const row = mine.data.find((p) => p.id === projectId)!;
  await as(who.token).post(`/me/project-invites/${row.invite_id}/accept`).expect(200);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  k = conversationKit(h, '9427');
  owner = await k.homeowner('Asha Rao', 'homeowner');
  viewer = await k.homeowner('Kabir Das', 'homeowner');
  stranger = await k.homeowner('Neha Jain', 'homeowner');
  pro = await k.verifiedPro('Ankit Sharma');
  await h.valkey.flushdb();
  for (const f of [
    'plan_studio',
    'project_spine',
    'canvas_web',
    'project_record',
    'boards',
    'smc_journey',
  ])
    await setting(`features.${f}`, true);
  await h.db.sql`UPDATE settings SET value = '10'::jsonb WHERE key = 'projects.max_members'`;
  const make = async (name: string) =>
    HomeProjectDetail.parse(
      (await as(owner.token).post('/home-projects', { name }).expect(201)).body,
    ).id;
  emptyId = await make('New home');
  projectId = await make('Our flat');
  await join(viewer, 'viewer');

  const { sql } = h.db;
  const asset = (kind: string, title: string, extra: { board?: string; gone?: boolean } = {}) =>
    sql`INSERT INTO project_assets (project_id, kind, board_id, title, source_kind, provenance, added_by, deleted_at)
        VALUES (${projectId}, ${kind}, ${extra.board ?? null}, ${title}, 'board', '{}'::jsonb,
                ${owner.userId}, ${extra.gone ? '2026-12-12T00:00:00Z' : null})`;
  const board = async (name: string) =>
    (
      await sql<{ id: string }[]>`
        INSERT INTO boards (owner_user_id, name) VALUES (${owner.userId}, ${name}) RETURNING id`
    )[0]!.id;
  await asset('board', 'Bedroom', { board: await board('Bedroom') });
  await asset('board', 'Kitchen', { board: await board('Kitchen') });
  await asset('board', 'Taken out', { board: await board('Taken out'), gone: true });
  await as(owner.token)
    .post('/canvas/documents', { title: 'Living room', home_project_id: projectId })
    .set('Idempotency-Key', randomUUID())
    .expect(201);

  const plan = async (title: string, at: string, gone = false) =>
    (
      await sql<{ id: string }[]>`
        INSERT INTO home_plans (owner_user_id, project_id, title, current_version, updated_at, deleted_at)
        VALUES (${owner.userId}, ${projectId}, ${title}, 1, ${at}, ${gone ? at : null}) RETURNING id`
    )[0]!.id;
  newerPlan = await plan('Ground floor', '2026-12-10T00:00:00Z');
  await plan('First idea', '2026-12-01T00:00:00Z');
  await plan('Deleted', '2026-12-12T00:00:00Z', true);

  const conversation = await k.enquire(owner.token, pro.proId);
  jobId = (
    await sql<{ id: string }[]>`
      INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                            created_by_user_id, home_project_id)
      VALUES (${conversation.conversation.id}, ${owner.userId}, ${pro.proId}, 'Kitchen', 'proposed',
              ${pro.userId}, ${projectId}) RETURNING id`
  )[0]!.id;
  await sql`INSERT INTO project_estimates (project_id, version, status, total_paise, sent_at)
            VALUES (${jobId}, 1, 'sent', 120000, now())`;
  await sql`INSERT INTO project_estimates (project_id, version, status, total_paise, change_reason)
            VALUES (${jobId}, 2, 'draft', 990000, 'Added a loft')`;
  await sql`
    INSERT INTO approvals (home_project_id, subject_kind, subject_id, subject_version, scope, decision,
                           approver_user_id, approver_role, approver_name_snapshot, wording_version, content_hash)
    VALUES (${projectId}, 'plan_version', ${newerPlan}, 1, 'design', 'approved', ${owner.userId},
            'homeowner', 'Asha Rao', 'test-v1', ${'a'.repeat(64)})`;
});
afterAll(async () => {
  await h?.close();
});

describe('home project progress (SMC-26)', () => {
  it('counts what the records hold, and not what was removed, deleted or is still a draft', async () => {
    expect(await progress(owner)).toEqual({
      project_id: projectId,
      designs: 0,
      boards: 2,
      canvases: 1,
      plans: 2,
      estimates: 1,
      quotations: null,
      approvals: 1,
      plan_id: newerPlan,
      job_id: jobId,
    });
  });

  it('a quote sent again as a new version is still one quote', async () => {
    const { sql } = h.db;
    const set = (one: string, two: string) => sql`
      UPDATE project_estimates SET status = (CASE version WHEN 1 THEN ${one} ELSE ${two} END)::project_estimate_status,
             sent_at = CASE WHEN version = 2 AND ${two} = 'draft' THEN NULL ELSE coalesce(sent_at, now()) END
       WHERE project_id = ${jobId}`;
    await set('superseded', 'sent');
    expect((await progress(owner)).estimates).toBe(1);
    await set('sent', 'draft');
  });

  it('agrees with the project list it links to', async () => {
    const list = ProjectAssetList.parse(
      (await as(owner.token).get(`/home-projects/${projectId}/assets`).expect(200)).body,
    );
    const p = await progress(owner);
    expect([list.counts.board, list.counts.canvas_document]).toEqual([p.boards, p.canvases]);
  });

  it('a new home is all zeroes', async () => {
    expect(await progress(owner, emptyId)).toEqual({
      project_id: emptyId,
      designs: 0,
      boards: 0,
      canvases: 0,
      plans: 0,
      estimates: 0,
      quotations: null,
      approvals: 0,
      plan_id: null,
      job_id: null,
    });
  });

  it('a member with no seat on the job learns nothing about its estimates', async () => {
    const p = await progress(viewer);
    expect([p.boards, p.estimates, p.job_id]).toEqual([2, null, null]);
  });

  it('a stranger, and the professional who is not on the project, get 404', async () => {
    for (const who of [stranger, pro]) {
      const r = await as(who.token).get(`/home-projects/${projectId}/progress`).expect(404);
      expect(ErrorEnvelope.parse(r.body).error.code).toBe('PROJECT_NOT_FOUND');
    }
    await request(h.app.getHttpServer())
      .get(`${API}/home-projects/${projectId}/progress`)
      .expect(401);
  });

  it('carries no price or band, though the estimate has one', async () => {
    const r = await as(owner.token).get(`/home-projects/${projectId}/progress`).expect(200);
    expect(JSON.stringify(r.body)).not.toMatch(/paise|price|band|total|120000/i);
  });

  it('follows the switches of the lists it links to', async () => {
    await setting('features.project_record', false);
    const noRecord = await progress(owner);
    expect([noRecord.estimates, noRecord.job_id]).toEqual([null, null]);
    await setting('features.project_record', true);
    await setting('features.plan_studio', false);
    const noPlans = await progress(owner);
    expect([noPlans.plans, noPlans.plan_id]).toEqual([null, null]);
    await setting('features.plan_studio', true);
  });

  it('is not there while the switch, or the project record under it, is off', async () => {
    for (const f of ['features.smc_journey', 'features.project_spine']) {
      await setting(f, false);
      const r = await as(owner.token).get(`/home-projects/${projectId}/progress`).expect(404);
      expect(ErrorEnvelope.parse(r.body).error.code).toBe('FEATURE_OFF');
      await setting(f, true);
    }
  });
});
