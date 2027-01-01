import { randomUUID } from 'node:crypto';
import {
  HomeNextStepResponse,
  HomeProjectDetail,
  OtpVerifyResult,
  ProjectCardList,
} from '@tatva/contracts';
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DevLogSmsSender } from '../src/modules/auth/sms/dev-log.sender';
import { SMS_SENDER } from '../src/modules/auth/sms/sms-sender';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * UX-04: `GET /home-projects/:id/next-step` and `POST .../next-step/dismiss` on the real
 * AppModule: the rule table walked over real records, "Not now" for 24 hours and private to the
 * member, and 404 for a stranger or while the switch is off. Every name is a test fixture.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let owner: Member;
let stranger: Member;
let pro: Member & { proId: string };
let projectId: string;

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
const step = async (who: Member = owner) =>
  HomeNextStepResponse.parse(
    (await as(who.token).get(`/home-projects/${projectId}/next-step`).expect(200)).body,
  ).step;

const asset = (kind: string, title: string) =>
  h.db.sql`INSERT INTO project_assets (project_id, kind, title, source_kind, provenance, added_by)
           VALUES (${projectId}, ${kind}, ${title}, 'upload', '{}'::jsonb, ${owner.userId})`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  k = conversationKit(h, '9431');
  owner = await k.homeowner('Asha Rao', 'homeowner');
  stranger = await k.homeowner('Neha Jain', 'homeowner');
  pro = await k.verifiedPro('Ankit Sharma');
  await h.valkey.flushdb();
  for (const f of ['plan_studio', 'project_spine', 'smc_nav_v3', 'mvx_home_next_step'])
    await setting(`features.${f}`, true);
  projectId = HomeProjectDetail.parse(
    (await as(owner.token).post('/home-projects', { name: 'Our flat' }).expect(201)).body,
  ).id;
});
afterAll(async () => {
  if (h) await setting('features.mvx_home_next_step', false);
  await h?.close();
});

describe('Home next step (UX-04)', () => {
  it('is 404 while the switch is off', async () => {
    await setting('features.mvx_home_next_step', false);
    await as(owner.token).get(`/home-projects/${projectId}/next-step`).expect(404);
    await as(owner.token)
      .post(`/home-projects/${projectId}/next-step/dismiss`, { step_id: 'add_brief' })
      .expect(404);
    await setting('features.mvx_home_next_step', true);
    // It follows navigation V3 (registry `requires`): off there, off here.
    await setting('features.smc_nav_v3', false);
    await as(owner.token).get(`/home-projects/${projectId}/next-step`).expect(404);
    await setting('features.smc_nav_v3', true);
  });

  it('a stranger gets 404, never a hint that the project exists', async () => {
    await as(stranger.token).get(`/home-projects/${projectId}/next-step`).expect(404);
    // AC-7: 10 of 10 ids, read and dismissed, answer the same whether or not the project exists.
    const said = new Set<string>();
    for (const id of [projectId, ...Array.from({ length: 9 }, () => randomUUID())]) {
      const read = await as(stranger.token).get(`/home-projects/${id}/next-step`).expect(404);
      const { code, message } = (read.body as { error: { code: string; message: string } }).error;
      said.add(`${code} ${message}`);
      await as(stranger.token)
        .post(`/home-projects/${id}/next-step/dismiss`, { step_id: 'add_brief' })
        .expect(404);
    }
    expect(said.size).toBe(1);
  });

  it('counts the room and budget kept from a consultation, for those who may edit only', async () => {
    const viewer = await k.homeowner('Kabir Das', 'homeowner');
    const editor = await k.homeowner('Ravi Rao', 'homeowner');
    for (const [who, role] of [
      [viewer, 'viewer'],
      [editor, 'editor'],
    ] as const)
      await h.db.sql`
        INSERT INTO project_members (project_id, user_id, role, status, invited_by)
        VALUES (${projectId}, ${who.userId}, ${role}, 'active', ${owner.userId})`;
    const keep = (brief: object | null) => h.db.sql`
      UPDATE home_projects SET request_brief = ${brief ? JSON.stringify(brief) : null}::jsonb
       WHERE id = ${projectId}`;
    const none = [
      { room_focus: 'kitchen', timeline: 'exploring' },
      { budget_band: '5_to_15l' },
      { room_focus: 'kitchen', budget_band: 'plenty' },
    ];
    for (const brief of none) {
      await keep(brief);
      expect((await step())?.id, JSON.stringify(brief)).toBe('add_brief');
    }
    await keep({ room_focus: 'kitchen', budget_band: '5_to_15l' });
    expect((await step())?.id).toBe('find_ideas');
    expect((await step(editor))?.id).toBe('find_ideas');
    // A viewer never learns what was asked of a professional.
    expect((await step(viewer))?.id).toBe('add_brief');
    await keep(null);
  });

  it('walks the rule table over the records', async () => {
    expect((await step())?.id).toBe('add_brief');
    await h.db.sql`UPDATE home_projects SET brief = '{"rooms":1}'::jsonb WHERE id = ${projectId}`;
    expect((await step())?.id).toBe('find_ideas');
    for (let i = 0; i < 5; i++) await asset('library_asset', `Idea ${i}`);
    const concept = await step();
    expect(concept?.id).toBe('create_concept');
    expect(concept?.reason).toBe('Suggested by your project');
    await asset('studio_design', 'Concept');
    expect((await step())?.id).toBe('find_professionals');
    const conversation = await k.enquire(owner.token, pro.proId);
    const [job] = await h.db.sql<{ id: string }[]>`
      INSERT INTO projects (conversation_id, homeowner_user_id, professional_id, title, status,
                            created_by_user_id, home_project_id)
      VALUES (${conversation.conversation.id}, ${owner.userId}, ${pro.proId}, 'Kitchen', 'proposed',
              ${pro.userId}, ${projectId}) RETURNING id`;
    expect((await step())?.id).toBe('check_messages');
    await h.db.sql`INSERT INTO project_estimates (project_id, version, status, total_paise, sent_at)
                   VALUES (${job!.id}, 1, 'sent', 120000, now())`;
    const quote = await step();
    expect(quote?.id).toBe('compare_quotes');
    expect(quote?.action.route).toBe(`/projects/${job!.id}`);
    await h.db.sql`UPDATE project_estimates SET status = 'accepted', decided_at = now(),
                    decided_by_user_id = ${owner.userId} WHERE project_id = ${job!.id}`;
    await h.db
      .sql`UPDATE projects SET status = 'active', accepted_estimate_version = 1, accepted_at = now()
                    WHERE id = ${job!.id}`;
    expect((await step())?.id).toBe('see_progress');
  });

  it('"Not now" hides a step for 24 hours and shows the next lower one', async () => {
    const before = await step();
    expect(before?.id).toBe('see_progress');
    const after = HomeNextStepResponse.parse(
      (
        await as(owner.token)
          .post(`/home-projects/${projectId}/next-step/dismiss`, { step_id: 'see_progress' })
          .expect(200)
      ).body,
    );
    expect(after.step?.id).toBe('check_messages');
    const [row] = await h.db.sql<{ hours: number }[]>`
      SELECT extract(epoch FROM (until - now())) / 3600 AS hours
        FROM home_project_step_dismissals
       WHERE home_project_id = ${projectId} AND user_id = ${owner.userId}`;
    expect(Math.round(row!.hours)).toBe(24);
    // Expired dismissals no longer hide the step.
    await h.db.sql`UPDATE home_project_step_dismissals SET until = now() - interval '1 minute'`;
    expect((await step())?.id).toBe('see_progress');
  });

  it('"Not now" on the phone holds on the website too, until the day is over (AC-6)', async () => {
    // The same person signs in again, as a browser does: a second session of its own.
    await h.valkey.flushdb();
    const phone = '9431200000';
    await as('').post('/auth/otp/request', { phone }).expect(202);
    const web = OtpVerifyResult.parse(
      (
        await as('')
          .post('/auth/otp/verify', {
            phone,
            code: h.app.get<DevLogSmsSender>(SMS_SENDER).sent.at(-1)!.code,
          })
          .expect(200)
      ).body,
    ).session.token;
    const site: Member = { token: web, userId: owner.userId };
    expect(web).not.toBe(owner.token);
    const shown = (await step())!;
    expect((await step(site))?.id).toBe(shown.id);
    await as(owner.token)
      .post(`/home-projects/${projectId}/next-step/dismiss`, { step_id: shown.id })
      .expect(200);
    const next = await step(site);
    expect(next?.id).not.toBe(shown.id);
    expect(next).toEqual(await step());
    // One minute before the end it still holds; after it, both show the step again.
    const until = (minutes: number) => h.db.sql`
      UPDATE home_project_step_dismissals SET until = now() + ${`${minutes} minutes`}::interval
       WHERE home_project_id = ${projectId} AND user_id = ${owner.userId}`;
    await until(1);
    expect((await step(site))?.id).toBe(next?.id);
    await until(-1);
    expect((await step(site))?.id).toBe(shown.id);
    expect((await step())?.id).toBe(shown.id);
  });

  it('UX-07: each project card has its rooms and its step, for those who may see them', async () => {
    const cards = async (who: Member) =>
      ProjectCardList.parse((await as(who.token).get('/me/project-cards').expect(200)).body).data;
    const mine = (await cards(owner)).find((c) => c.id === projectId)!;
    // The same step as the project's own read, and nothing said of rooms before there is a plan.
    expect(mine.next?.id).toBe((await step())?.id);
    expect(mine.rooms).toBeNull();
    const plan = applyPlanCommand(createBlankPlan('Our flat'), {
      type: 'add_rect_room',
      x_mm: 0,
      y_mm: 0,
      w_mm: 3_000,
      h_mm: 3_000,
      name: 'Bedroom',
      room_type: 'bedroom',
    });
    await as(owner.token).post('/plans', { scene: plan, project_id: projectId }).expect(201);
    expect((await cards(owner))[0]).toMatchObject({ id: projectId, rooms: 1 });

    // Someone invited sees no card until they join; a viewer then reads the rooms, never a step.
    const guest = await k.homeowner('Isha Sen', 'homeowner');
    await h.db.sql`
      INSERT INTO project_members (project_id, user_id, role, status, invited_by)
      VALUES (${projectId}, ${guest.userId}, 'viewer', 'invited', ${owner.userId})`;
    expect(await cards(guest)).toEqual([]);
    await h.db.sql`UPDATE project_members SET status = 'active' WHERE user_id = ${guest.userId}`;
    expect(await cards(guest)).toEqual([{ id: projectId, rooms: 1, next: null }]);
    expect(await cards(stranger)).toEqual([]);

    // "Not now" and the switch hold here too.
    await as(owner.token)
      .post(`/home-projects/${projectId}/next-step/dismiss`, { step_id: mine.next!.id })
      .expect(200);
    expect((await cards(owner))[0]!.next?.id).toBe((await step())?.id);
    await setting('features.mvx_home_next_step', false);
    expect((await cards(owner))[0]!.next).toBeNull();
    await setting('features.mvx_home_next_step', true);
    await setting('features.project_spine', false);
    await as(owner.token).get('/me/project-cards').expect(404);
    await setting('features.project_spine', true);
  });

  it('refuses a step name it does not know', async () => {
    await as(owner.token)
      .post(`/home-projects/${projectId}/next-step/dismiss`, { step_id: 'launch_rocket' })
      .expect(400);
  });
});
