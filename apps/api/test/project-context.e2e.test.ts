import {
  ErrorEnvelope,
  HomeProjectDetail,
  ProjectContext,
  SpineProjectList,
} from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan, emptyRequirements } from '@tatva/design';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/** INT-01: `GET /home-projects/:id/context`: who may read which audience, and the ETag. */
let h: Harness;
type Member = { token: string; userId: string };
let owner: Member;
let viewer: Member;
let editor: Member;
let stranger: Member;
let projectId: string;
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
const path = (q = '') => `/home-projects/${projectId}/context${q}`;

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
  const make = memberFactory(h, '97584');
  const next = async (name: string) => {
    const m = await make(name, 'homeowner');
    await h.valkey.flushdb();
    return m;
  };
  owner = await next('Asha Rao');
  viewer = await next('Kabir Das');
  editor = await next('Meera Shah');
  stranger = await next('Neha Jain');
  for (const f of ['features.plan_studio', 'features.plan_generation', 'features.project_spine'])
    await setting(f, { enabled: true });
  await h.db.sql`UPDATE settings SET value = '10'::jsonb WHERE key = 'projects.max_members'`;
  projectId = HomeProjectDetail.parse(
    (await as(owner.token).post('/home-projects', { name: 'Rao residence' }).expect(201)).body,
  ).id;
  const scene = applyPlanCommand(createBlankPlan('Rao residence'), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_000,
    name: "Aryan's room",
    room_type: 'bedroom',
  });
  await as(owner.token).post('/plans', { scene, project_id: projectId }).expect(201);
  await as(owner.token)
    .patch(`/home-projects/${projectId}`, {
      requirements: { ...emptyRequirements(), bedrooms: 3, city: 'Indore' },
    })
    .expect(200);
  await h.db.sql`INSERT INTO user_interests (user_id, axis, key, source)
                 VALUES (${owner.userId}, 'style', 'japandi', 'chosen')`;
  await join(viewer, 'viewer');
  await join(editor, 'editor');
});
afterAll(async () => {
  await h?.close();
});

describe('project context (INT-01)', () => {
  it('the owner reads the place, the rooms with sizes, the links and their own styles', async () => {
    const c = ProjectContext.parse((await as(owner.token).get(path()).expect(200)).body);
    expect(c.project).toEqual({ id: projectId, name: 'Rao residence', kind: 'project' });
    expect(c.place).toEqual({ city: 'Indore' });
    expect(c.rooms![0]).toMatchObject({ name: "Aryan's room", type: 'bedroom' });
    expect(c.rooms![0]!.area_sqft).toBeGreaterThan(0);
    expect(c.linked!.plans.count).toBe(1);
    expect(c.linked!.boards).toEqual({ count: 0, ids: [] });
    expect(c.style_hints).toEqual(['japandi']);
  });

  it("a viewer reads it without the owner's interests", async () => {
    const c = ProjectContext.parse(
      (await as(viewer.token).get(path('?for=self')).expect(200)).body,
    );
    expect(c.place).toEqual({ city: 'Indore' });
    expect(c.style_hints).toBeUndefined();
  });

  it('tatva_ai is for the owner and an editor, with no names or ids', async () => {
    for (const who of [owner, editor]) {
      const res = await as(who.token).get(path('?for=tatva_ai')).expect(200);
      const all = JSON.stringify(ProjectContext.parse(res.body));
      for (const secret of ['Rao', 'Aryan', projectId]) expect(all).not.toContain(secret);
    }
    const res = await as(viewer.token).get(path('?for=tatva_ai')).expect(404);
    expect(ErrorEnvelope.parse(res.body).error.code).toBe('NOT_FOUND');
  });

  it('returns the kept answers to the owner and editors, never to a viewer', async () => {
    const kept = {
      room_focus: 'kitchen',
      area_sqft: 120,
      budget_band: '5_to_15l',
      timeline: '1_to_3_months',
      pincode: '452001',
    };
    await h.db.sql`UPDATE home_projects SET request_brief = ${JSON.stringify(kept)}::jsonb
                    WHERE id = ${projectId}`;
    for (const who of [owner, editor]) {
      const c = ProjectContext.parse((await as(who.token).get(path()).expect(200)).body);
      expect(c.request_brief).toEqual(kept);
      expect(c.place).toEqual({ city: 'Indore', pincode_area: '452' });
    }
    const seen = ProjectContext.parse((await as(viewer.token).get(path()).expect(200)).body);
    expect(seen.request_brief).toBeUndefined();
    expect(seen.place).toEqual({ city: 'Indore' });
    const ai = JSON.stringify((await as(owner.token).get(path('?for=tatva_ai')).expect(200)).body);
    expect(ai).toContain('5_to_15l');
    expect(ai).not.toContain('452001');
  });

  it('a stranger gets 404, and there is no professional audience', async () => {
    const res = await as(stranger.token).get(path()).expect(404);
    expect(ErrorEnvelope.parse(res.body).error.code).toBe('NOT_FOUND');
    await as(owner.token).get(path('?for=professional')).expect(400);
  });

  it('answers 304 until something on the project changes', async () => {
    const first = await as(owner.token).get(path()).expect(200);
    const etag = first.headers.etag!;
    expect(first.headers['cache-control']).toBe('private, no-cache');
    await as(owner.token).get(path()).set('If-None-Match', etag).expect(304);
    await as(owner.token).patch(`/home-projects/${projectId}`, { name: 'Our home' }).expect(200);
    const after = await as(owner.token).get(path()).set('If-None-Match', etag).expect(200);
    expect(ProjectContext.parse(after.body).project.name).toBe('Our home');
  });

  it('is 404 while Plan Studio is off, like the project read', async () => {
    await setting('features.plan_studio', { enabled: false });
    try {
      await as(owner.token).get(path()).expect(404);
    } finally {
      await setting('features.plan_studio', { enabled: true });
    }
  });
});
