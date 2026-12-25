import {
  BrainPanel,
  ErrorEnvelope,
  HomeProjectDetail,
  PlanDetail,
  ProjectBrain,
  SpineProjectList,
} from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan, emptyRequirements } from '@tatva/design';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * P2.3 (design parity 027): `GET /home-projects/:id/brain`, the Project Brain computed on read from
 * the project's existing records. Any member reads it; a stranger gets 404; a project with nothing
 * yet is a valid empty Brain; approvals and estimates drop out while the project spine is off.
 */
let h: Harness;
const PREFIX = '97581';
type Member = { token: string; userId: string };
let owner: Member;
let viewer: Member;
let stranger: Member;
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
const brainOf = async (token: string, id: string) =>
  ProjectBrain.parse((await as(token).get(`/home-projects/${id}/brain`).expect(200)).body);

async function join(projectId: string, who: Member, role: string) {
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
  viewer = await make('Kabir Das', 'homeowner');
  await h.valkey.flushdb();
  stranger = await make('Neha Jain', 'homeowner');
  await h.valkey.flushdb();
  for (const f of ['features.plan_studio', 'features.project_spine'])
    await setting(f, { enabled: true });
  await h.db.sql`UPDATE settings SET value = '10'::jsonb WHERE key = 'projects.max_members'`;
});
afterAll(async () => {
  await h?.close();
});

describe('Project Brain (027)', () => {
  let emptyId: string;
  let projectId: string;

  beforeAll(async () => {
    emptyId = HomeProjectDetail.parse(
      (await as(owner.token).post('/home-projects', { name: 'Empty home' }).expect(201)).body,
    ).id;
    projectId = HomeProjectDetail.parse(
      (await as(owner.token).post('/home-projects', { name: 'Rao residence' }).expect(201)).body,
    ).id;
    const scene = applyPlanCommand(createBlankPlan('Rao residence'), {
      type: 'add_rect_room',
      x_mm: 0,
      y_mm: 0,
      w_mm: 4_000,
      h_mm: 3_000,
      name: 'Living',
      room_type: 'living',
    });
    PlanDetail.parse(
      (await as(owner.token).post('/plans', { scene, project_id: projectId }).expect(201)).body,
    );
    await as(owner.token)
      .patch(`/home-projects/${projectId}`, {
        requirements: { ...emptyRequirements(), bedrooms: 3, budget: 'comfort' },
      })
      .expect(200);
    await join(projectId, viewer, 'viewer');
  });

  it('a project with nothing yet is a valid empty Brain', async () => {
    const b = await brainOf(owner.token, emptyId);
    expect(b).toMatchObject({
      project_id: emptyId,
      project_name: 'Empty home',
      plan_id: null,
      plan_version: null,
      attention: [],
      asked: [],
      decisions: [],
      rooms: [],
      finishes: [],
      approvals: [],
    });
  });

  it('reads the requirement list, the plan rooms and the budget from one read', async () => {
    const b = await brainOf(owner.token, projectId);
    expect(b.plan_version).not.toBeNull();
    expect(b.asked.find((r) => r.key === 'bedrooms')).toMatchObject({ status: 'open' });
    expect(b.attention.some((a) => a.key === 'requirement:bedrooms' && a.kind === 'open')).toBe(
      true,
    );
    expect(b.rooms.find((r) => r.text === 'Living')).toMatchObject({ evidence: 'calculated' });
    expect(b.rooms.find((r) => r.text === 'Living')!.floor_area_mm2).toBeGreaterThan(0);
    expect(b.constraints.find((c) => c.key === 'budget')).toMatchObject({
      text: 'Budget: Balanced',
    });
    expect(b.sources).toEqual(
      expect.arrayContaining(['requirements', 'approvals', 'plan', 'rooms', 'estimates']),
    );
  });

  it('a member reads it; a stranger gets 404 NOT_FOUND', async () => {
    await brainOf(viewer.token, projectId);
    const res = await as(stranger.token).get(`/home-projects/${projectId}/brain`).expect(404);
    expect(ErrorEnvelope.parse(res.body).error.code).toBe('NOT_FOUND');
  });

  it('the Brain page names a product a moodboard linked without a title', async () => {
    await setting('features.mvx_brain_panel', { enabled: true });
    try {
      const [m] = await h.db.sql<{ id: string }[]>`
        INSERT INTO catalogue_makers (slug, name) VALUES ('brain-maker', 'Brain Maker') RETURNING id`;
      const [p] = await h.db.sql<{ id: string }[]>`
        INSERT INTO catalogue_products (maker_id, slug, name, category)
        VALUES (${m!.id}, 'brain-cane-chair', 'Cane lounge chair', 'chair') RETURNING id`;
      await h.db.sql`
        INSERT INTO project_assets (project_id, kind, catalogue_product_id, source_kind, provenance, added_by)
        VALUES (${projectId}, 'product', ${p!.id}, 'catalogue',
                ${JSON.stringify({ origin: 'catalogue', linked_by: 'member' })}::jsonb, ${owner.userId})`;
      const panel = BrainPanel.parse(
        (await as(owner.token).get(`/home-projects/${projectId}/brain-panel`).expect(200)).body,
      );
      expect(
        panel.sections.find((x) => x.key === 'selections')!.items.map((i) => [i.text, i.detail]),
      ).toContainEqual(['Cane lounge chair', 'Product']);
    } finally {
      await setting('features.mvx_brain_panel', { enabled: false });
    }
  });

  it('with the project spine off, approvals and estimates drop out instead of failing', async () => {
    await setting('features.project_spine', { enabled: false });
    try {
      const b = await brainOf(owner.token, projectId);
      expect(b.approvals).toBeNull();
      expect(b.sources).not.toContain('approvals');
      expect(b.sources).not.toContain('estimates');
    } finally {
      await setting('features.project_spine', { enabled: true });
    }
  });

  it('with Plan Studio off, the route is 404 like the home project read', async () => {
    await setting('features.plan_studio', { enabled: false });
    try {
      await as(owner.token).get(`/home-projects/${projectId}/brain`).expect(404);
    } finally {
      await setting('features.plan_studio', { enabled: true });
    }
  });
});
