import { randomUUID } from 'node:crypto';
import {
  BrainPanel,
  HomeNextStepResponse,
  HomeProjectDetail,
  ProjectBrain,
  ProjectJourney,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * INT-07 on the real AppModule: a project walked from empty to a finished job, the same next step as
 * the Home card at every point, who may read what, "Not needed", and the budget conflict. Every name
 * is a test fixture.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let owner: Member;
let stranger: Member;
const people: Partial<Record<'editor' | 'viewer' | 'professional', Member>> = {};
let pro: Member & { proId: string };
let id: string;
let jobId: string;

const API = '/api/v1';
const as = (t: string) => ({
  get: (p: string) => request(h.app.getHttpServer()).get(`${API}${p}`).set(bearer(t)),
  post: (p: string, b: object = {}) =>
    request(h.app.getHttpServer()).post(`${API}${p}`).set(bearer(t)).send(b),
});
const setting = (key: string, on: boolean) =>
  h.db.sql`INSERT INTO settings (key, value, description)
           VALUES (${`features.${key}`}, ${JSON.stringify({ enabled: on })}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const journey = async (who: Member = owner) =>
  ProjectJourney.parse((await as(who.token).get(`/home-projects/${id}/journey`).expect(200)).body);
const panel = async (who: Member = owner) =>
  BrainPanel.parse((await as(who.token).get(`/home-projects/${id}/brain-panel`).expect(200)).body);
const states = async () =>
  Object.fromEntries((await journey()).stages.map((s) => [s.key, s.state] as const));
const asset = (kind: string, title: string) =>
  h.db.sql`INSERT INTO project_assets (project_id, kind, title, source_kind, provenance, added_by)
           VALUES (${id}, ${kind}, ${title}, 'upload', '{}'::jsonb, ${owner.userId})`;
/** AC-2: the journey's step is the card's step, whatever the records say. */
const sameStep = async () => {
  const card = HomeNextStepResponse.parse(
    (await as(owner.token).get(`/home-projects/${id}/next-step`).expect(200)).body,
  ).step;
  expect((await journey()).next_step).toEqual(card);
};

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9432');
  owner = await k.homeowner('Asha Rao', 'homeowner');
  stranger = await k.homeowner('Neha Jain', 'homeowner');
  pro = await k.verifiedPro('Ankit Sharma');
  people.editor = await k.homeowner('Edit Rao', 'homeowner');
  people.viewer = await k.homeowner('View Rao', 'homeowner');
  people.professional = pro;
  await h.valkey.flushdb();
  for (const f of [
    'plan_studio',
    'project_spine',
    'project_record',
    'smc_nav_v3',
    'mvx_home_next_step',
    'mvx_brain_panel',
  ])
    await setting(f, true);
  id = HomeProjectDetail.parse(
    (await as(owner.token).post('/home-projects', { name: 'Our flat' }).expect(201)).body,
  ).id;
  for (const [role, who] of Object.entries(people))
    await h.db.sql`INSERT INTO project_members (project_id, user_id, role, status, invited_by)
                   VALUES (${id}, ${who.userId}, ${role}, 'active', ${owner.userId})`;
});
afterAll(async () => {
  if (h) await setting('mvx_brain_panel', false);
  await h?.close();
});

describe('project journey (INT-07)', () => {
  it('walks from an empty project to a finished job', async () => {
    expect(await states()).toMatchObject({ ideas: 'current', brief: 'todo', job: 'todo' });
    await sameStep();
    for (let i = 0; i < 5; i++) await asset('library_asset', `Idea ${i}`);
    expect(await states()).toMatchObject({ ideas: 'done', brief: 'current' });
    await sameStep();
    await h.db.sql`UPDATE home_projects
                      SET request_brief = '{"room_focus":"kitchen","budget_band":"under_5l","pincode":"122011"}'::jsonb,
                          brief = '{"rooms":1}'::jsonb WHERE id = ${id}`;
    expect(await states()).toMatchObject({ brief: 'done', concept: 'current' });
    await sameStep();
    await asset('studio_design', 'Warm kitchen');
    // Made is not chosen.
    expect(await states()).toMatchObject({ concept: 'current' });
    await sameStep();

    const conversation = await k.enquire(owner.token, pro.proId);
    const [job] = await h.db.sql<{ id: string }[]>`
      INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                            home_project_id, created_by_user_id, professional_name)
      VALUES (${conversation.conversation.id}, ${owner.userId}, ${pro.proId}, 'Kitchen', 'proposed',
              ${id}, ${pro.userId}, 'Sharma Works') RETURNING id`;
    jobId = job!.id;
    expect(await states()).toMatchObject({ professional: 'done', quote: 'todo' });
    // 7 lakh against "up to 5 lakh": more than 20% over.
    await h.db.sql`INSERT INTO project_estimates (project_id, version, status, sent_at, total_paise,
                                                  subtotal_paise)
                   VALUES (${jobId}, 1, 'sent', now(), 70000000, 70000000)`;
    expect(await states()).toMatchObject({ quote: 'current' });
    await sameStep();
    await h.db.sql`UPDATE project_estimates SET status = 'accepted', decided_at = now(),
                          decided_by_user_id = ${owner.userId} WHERE project_id = ${jobId}`;
    await h.db.sql`UPDATE projects SET status = 'active', accepted_estimate_version = 1,
                          accepted_at = now() WHERE id = ${jobId}`;
    await h.db.sql`INSERT INTO project_milestones (project_id, milestone_key, seq, title,
                          agreed_condition, planned_date, due_date, estimate_version)
                   VALUES (${jobId}, ${randomUUID()}, 1, 'Demolition', '', current_date, current_date, 1)`;
    expect(await states()).toMatchObject({ quote: 'done', job: 'current' });
    expect((await journey()).stages.at(-1)).toMatchObject({
      counts: ['0 of 1 milestone confirmed'],
      link: { kind: 'job', id: jobId },
    });
    await sameStep();
  });

  it('shows each reader only their share', async () => {
    await as(stranger.token).get(`/home-projects/${id}/journey`).expect(404);
    await as(stranger.token).get(`/home-projects/${id}/brain-panel`).expect(404);
    await request(h.app.getHttpServer()).get(`${API}/home-projects/${id}/journey`).expect(401);

    const viewer = await journey(people.viewer);
    expect(viewer.stages.map((s) => s.key)).not.toContain('quote');
    expect(viewer.stages.every((s) => s.link === null)).toBe(true);
    expect([viewer.next_step, viewer.can_skip]).toEqual([null, false]);
    for (const who of [people.viewer!, people.editor!]) {
      const seen = JSON.stringify(await panel(who));
      expect(seen).not.toContain('7,00,000');
      expect(seen).not.toContain('Quote accepted');
    }
    const theirs = await journey(pro);
    expect(theirs.stages.map((s) => s.key)).toEqual(['quote', 'job']);
    const shown = await panel(pro);
    expect(shown.audience).toBe('professional');
    const text = JSON.stringify(shown);
    for (const hidden of ['5 lakh', 'Kitchen', 'Warm kitchen', 'Asha', 'Edit', 'View'])
      expect(text, hidden).not.toContain(hidden);
    expect(text).toContain('Quote accepted');
  });

  it('only the owner or an editor marks a stage "Not needed", and may undo it', async () => {
    const skip = `/home-projects/${id}/journey/stages/plan/skip`;
    for (const who of [people.viewer!, pro, stranger]) await as(who.token).post(skip).expect(404);
    await as(owner.token).post(`/home-projects/${id}/journey/stages/money/skip`).expect(404);
    const after = ProjectJourney.parse(
      (await as(people.editor!.token).post(skip).expect(200)).body,
    );
    expect(after.stages.find((s) => s.key === 'plan')!.state).toBe('skipped');
    await as(owner.token).post(skip).expect(200);
    await as(owner.token).post(skip.replace('/skip', '/unskip')).expect(200);
    expect((await states()).plan).toBe('todo');
  });

  it('the owner settles a quote above the budget band; nobody else can', async () => {
    const [conflict] = (await panel()).conflicts;
    expect(conflict).toMatchObject({
      a: { text: 'Your budget: Up to 5 lakh rupees' },
      b: { text: 'The quote: Rs\u00a07,00,000' },
      job_id: jobId,
    });
    const path = `/home-projects/${id}/brain-panel/resolve`;
    const answer = { key: conflict!.key, keep: 'b' };
    for (const who of [people.editor!, people.viewer!, pro, stranger])
      await as(who.token).post(path, answer).expect(404);
    await as(owner.token)
      .post(path, { ...answer, key: 'budget:other' })
      .expect(404);
    const after = BrainPanel.parse((await as(owner.token).post(path, answer).expect(200)).body);
    // The same press again changes nothing.
    await as(owner.token).post(path, answer).expect(200);
    expect(after.conflicts).toEqual([]);
    const decisions = after.sections.find((s) => s.key === 'decisions')!.items.map((i) => i.text);
    expect(decisions).toContain('Budget changed to fit the quote. The quote: Rs\u00a07,00,000');
    const [row] = await h.db.sql<{ band: string; pin: string; n: number }[]>`
      SELECT request_brief->>'budget_band' AS band, request_brief->>'pincode' AS pin,
             jsonb_array_length(budget_decisions) AS n FROM home_projects WHERE id = ${id}`;
    expect(row).toEqual({ band: '5_to_15l', pin: '122011', n: 1 });
  });

  it('agrees with the Home card, names every source and keeps to each reader, over 24 projects', async () => {
    // AC-2: at least 20 projects. AC-3: at least 50 facts. AC-4: ten seen by a viewer, a professional, a stranger.
    const home = await k.homeowner('Farah Khan', 'homeowner');
    const bands = ['under_5l', '5_to_15l', '15_to_40l', '40l_plus'];
    const steps = new Set<string>();
    let facts = 0;
    for (let i = 0; i < 24; i++) {
      await h.valkey.flushdb();
      const brief = {
        ...(i % 2 ? { room_focus: 'kitchen' } : {}),
        ...(i % 3 ? { budget_band: bands[i % 4] } : {}),
        ...(i % 4 ? { pincode: `1229${10 + i}` } : {}),
      };
      const [p] = await h.db.sql<{ id: string }[]>`
        INSERT INTO home_projects (owner_user_id, name, request_brief, brief)
        VALUES (${home.userId}, ${`Sample ${i}`}, ${JSON.stringify(brief)}::jsonb,
                ${i % 5 > 1 ? '{"rooms":1}' : null}::jsonb) RETURNING id`;
      for (let a = 0; a < (i % 4) * 2; a++)
        await h.db.sql`
          INSERT INTO project_assets (project_id, kind, title, source_kind, provenance, added_by)
          VALUES (${p!.id}, ${a ? 'library_asset' : 'studio_design'}, ${`Private idea ${i}`}, 'upload',
                  '{}'::jsonb, ${home.userId})`;
      const at = `/home-projects/${p!.id}`;
      const read = async (who: Member) => ({
        journey: ProjectJourney.parse((await as(who.token).get(`${at}/journey`).expect(200)).body),
        panel: BrainPanel.parse((await as(who.token).get(`${at}/brain-panel`).expect(200)).body),
      });
      const mine = await read(home);
      const card = HomeNextStepResponse.parse(
        (await as(home.token).get(`${at}/next-step`).expect(200)).body,
      ).step;
      expect(mine.journey.next_step, `project ${i}`).toEqual(card);
      steps.add(card?.id ?? 'none');
      const sourced = (p: BrainPanel) => {
        for (const f of p.sections.flatMap((s) => s.items)) {
          facts += 1;
          expect(f.source.label.trim(), f.text).not.toBe('');
          expect(f.evidence, f.text).toBeTruthy();
        }
      };
      sourced(mine.panel);
      if (i % 2 === 0) continue;
      for (const [role, who] of [
        ['viewer', people.viewer!],
        ['professional', pro],
      ] as const)
        await h.db.sql`INSERT INTO project_members (project_id, user_id, role, status, invited_by)
                       VALUES (${p!.id}, ${who.userId}, ${role}, 'active', ${home.userId})`;
      const looks = await read(people.viewer!);
      expect([looks.journey.next_step, looks.journey.can_skip]).toEqual([null, false]);
      sourced(looks.panel);
      const theirs = JSON.stringify(await read(pro));
      for (const hidden of ['Private idea', 'lakh', '1229', 'Farah'])
        expect(theirs, `project ${i}`).not.toContain(hidden);
      for (const path of ['journey', 'brain-panel'])
        await as(stranger.token).get(`${at}/${path}`).expect(404);
    }
    expect(facts).toBeGreaterThanOrEqual(50);
    // The sample is not one answer over and over.
    expect(steps.size).toBeGreaterThan(2);
  }, 60_000);

  it('leaves the older Brain read as it was, and is 404 while off', async () => {
    ProjectBrain.parse((await as(owner.token).get(`/home-projects/${id}/brain`).expect(200)).body);
    await setting('mvx_brain_panel', false);
    await as(owner.token).get(`/home-projects/${id}/journey`).expect(404);
    await as(owner.token).get(`/home-projects/${id}/brain-panel`).expect(404);
    await as(owner.token).post(`/home-projects/${id}/journey/stages/plan/skip`).expect(404);
    await setting('mvx_brain_panel', true);
  });

  it('answers in under 400 ms at the median of 20 calls', async () => {
    await h.valkey.flushdb();
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const at = performance.now();
      await journey();
      times.push(performance.now() - at);
    }
    times.sort((a, b) => a - b);
    expect(times[10]!).toBeLessThan(400);
  });
});
