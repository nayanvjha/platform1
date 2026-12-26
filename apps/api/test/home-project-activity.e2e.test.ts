import {
  HomeProjectActivity,
  HomeProjectDetail,
  HomeProjectSteps,
  PlanDetail,
  PlanThread,
  SpineProjectList,
} from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { DESIGN_APPROVAL_WORDING_VERSION } from '@tatva/core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * Screens 023 and 026: `GET /home-projects/:id/activity`, read from the dated records a project
 * keeps. Any member reads it; a stranger gets 404; a comment shows only to someone who may open the
 * comments, and never with its words.
 */
let h: Harness;
const PREFIX = '97582';
type Member = { token: string; userId: string };
let owner: Member;
let commenter: Member;
let viewer: Member;
let stranger: Member;
let projectId: string;
let planId: string;
const server = () => h.app.getHttpServer();
const API = '/api/v1';
const as = (t: string) => ({
  get: (p: string) => request(server()).get(`${API}${p}`).set(bearer(t)),
  post: (p: string, b: object = {}) => request(server()).post(`${API}${p}`).set(bearer(t)).send(b),
  patch: (p: string, b: object) => request(server()).patch(`${API}${p}`).set(bearer(t)).send(b),
});
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const read = async (token: string, q = '') =>
  HomeProjectActivity.parse(
    (await as(token).get(`/home-projects/${projectId}/activity${q}`).expect(200)).body,
  );
const kinds = async (token: string, q = '') => (await read(token, q)).data.map((r) => r.kind);

async function join(who: Member, role: string) {
  const [u] = await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${who.userId}`;
  await as(owner.token)
    .post(`/home-projects/${projectId}/members`, { phone: u!.phone.slice(-10), role })
    .expect(201);
  const mine = SpineProjectList.parse((await as(who.token).get('/me/projects').expect(200)).body);
  await as(who.token)
    .post(`/me/project-invites/${mine.data.find((p) => p.id === projectId)!.invite_id}/accept`)
    .expect(200);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 10 });
  const make = memberFactory(h, PREFIX);
  owner = await make('Asha Rao', 'homeowner');
  await h.valkey.flushdb();
  commenter = await make('Kabir Das', 'homeowner');
  await h.valkey.flushdb();
  viewer = await make('Meera Shah', 'homeowner');
  await h.valkey.flushdb();
  stranger = await make('Neha Jain', 'homeowner');
  await h.valkey.flushdb();
  for (const f of ['features.plan_studio', 'features.project_spine'])
    await setting(f, { enabled: true });
  await h.db.sql`UPDATE settings SET value = '10'::jsonb WHERE key = 'projects.max_members'`;

  projectId = HomeProjectDetail.parse(
    (await as(owner.token).post('/home-projects', { name: 'Rao residence' }).expect(201)).body,
  ).id;
  const scene = applyPlanCommand(createBlankPlan('Ground floor'), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_000,
    name: 'Living',
    room_type: 'living',
  });
  const plan = PlanDetail.parse(
    (await as(owner.token).post('/plans', { scene, project_id: projectId }).expect(201)).body,
  );
  planId = plan.id;
  await join(commenter, 'commenter');
  await join(viewer, 'viewer');
  const steps = HomeProjectSteps.parse(
    (
      await as(owner.token)
        .post(`/home-projects/${projectId}/steps`, { title: 'Measure the kitchen' })
        .expect(201)
    ).body,
  );
  await as(owner.token)
    .patch(`/home-projects/${projectId}/steps/${steps.items[0]!.id}`, { done: true })
    .expect(200);
  PlanThread.parse(
    (
      await as(commenter.token)
        .post(`/plans/${planId}/threads`, {
          anchor: { kind: 'element', element_kind: 'room', element_id: plan.scene.rooms[0]!.id },
          body: 'Private words about the sofa',
        })
        .expect(201)
    ).body,
  );
  await as(owner.token)
    .post(`/home-projects/${projectId}/approvals`, {
      subject_kind: 'plan_version',
      subject_id: planId,
      version: 1,
      scope: 'design',
      decision: 'approved',
      wording_version: DESIGN_APPROVAL_WORDING_VERSION,
    })
    .expect(201);
});
afterAll(async () => {
  await h?.close();
});

describe('project activity (023, 026)', () => {
  it('lists what happened, newest first, with who did it and what it was about', async () => {
    const all = (await read(owner.token)).data;
    expect(new Set(all.map((r) => r.kind))).toEqual(
      new Set([
        'project_created',
        'plan_saved',
        'person_joined',
        'step_done',
        'comment_added',
        'approval',
      ]),
    );
    expect(all.at(-1)).toMatchObject({
      kind: 'project_created',
      actor: { first_name: 'Asha', is_me: true },
    });
    const at = all.map((r) => Date.parse(r.at));
    expect(at).toEqual([...at].sort((a, b) => b - a));
    expect(all.find((r) => r.kind === 'plan_saved')).toMatchObject({
      title: 'Ground floor',
      version: 1,
      plan_id: planId,
    });
    expect(all.find((r) => r.kind === 'step_done')).toMatchObject({ title: 'Measure the kitchen' });
    expect(all.find((r) => r.kind === 'approval')).toMatchObject({
      title: 'Ground floor',
      version: 1,
      approval: { subject_kind: 'plan_version', decision: 'approved' },
    });
    expect(all.filter((r) => r.kind === 'person_joined').map((r) => r.role)).toEqual([
      'viewer',
      'commenter',
    ]);
  });

  it('never carries the words of a comment, and tells a viewer of none', async () => {
    const res = await as(owner.token).get(`/home-projects/${projectId}/activity`).expect(200);
    expect(JSON.stringify(res.body)).not.toContain('sofa');
    expect(await kinds(commenter.token)).toContain('comment_added');
    expect(await kinds(viewer.token)).not.toContain('comment_added');
    expect(await kinds(viewer.token, '?group=comments')).toEqual([]);
    expect(await kinds(viewer.token)).toContain('plan_saved');
  });

  it('leaves out a comment across a block', async () => {
    await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id)
                   VALUES (${owner.userId}, ${commenter.userId})`;
    try {
      expect(await kinds(owner.token, '?group=comments')).toEqual([]);
    } finally {
      await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${owner.userId}`;
    }
    expect(await kinds(owner.token, '?group=comments')).toEqual(['comment_added']);
  });

  it('leaves out a comment the reader reported, for them only (PT-10 FR-3)', async () => {
    await h.db.sql`INSERT INTO reports (reporter_user_id, target_type, target_id, reason)
                   SELECT ${owner.userId}, 'plan_comment', c.id, 'spam'
                     FROM plan_comments c WHERE c.author_user_id = ${commenter.userId}`;
    try {
      expect(await kinds(owner.token, '?group=comments')).toEqual([]);
      expect(await kinds(commenter.token, '?group=comments')).toEqual(['comment_added']);
    } finally {
      await h.db.sql`DELETE FROM reports WHERE reporter_user_id = ${owner.userId}`;
    }
  });

  it('filters by group and by kind', async () => {
    expect(new Set(await kinds(owner.token, '?group=changes'))).toEqual(
      new Set(['project_created', 'plan_saved', 'step_done']),
    );
    expect(await kinds(owner.token, '?group=people')).toEqual(['person_joined', 'person_joined']);
    expect(await kinds(owner.token, '?group=approvals')).toEqual(['approval']);
    expect(await kinds(owner.token, '?kind=drawing_issued')).toEqual([]);
    expect(await kinds(owner.token, '?kind=plan_saved')).toEqual(['plan_saved']);
  });

  it('pages without a gap or a repeat, and a cursor works only where it was given', async () => {
    const all = (await read(owner.token)).data.map((r) => r.id);
    const seen: string[] = [];
    let cursor: string | null = null;
    let first: string | null = null;
    do {
      const page: HomeProjectActivity = await read(
        owner.token,
        `?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      seen.push(...page.data.map((r) => r.id));
      cursor = page.next_cursor;
      first ??= cursor;
    } while (cursor);
    expect(seen).toEqual(all);
    await as(owner.token)
      .get(`/home-projects/${projectId}/activity?group=people&cursor=${encodeURIComponent(first!)}`)
      .expect(400);
  });

  it('answers a stranger 404, and drops approvals while the project spine is off', async () => {
    await as(stranger.token).get(`/home-projects/${projectId}/activity`).expect(404);
    await setting('features.project_spine', { enabled: false });
    try {
      const off = await kinds(owner.token);
      expect(off).not.toContain('approval');
      expect(off).toContain('plan_saved');
    } finally {
      await setting('features.project_spine', { enabled: true });
    }
  });
});
