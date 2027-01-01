import {
  CLIENT_FEATURE,
  HEADER,
  HomeProjectDetail,
  OnboardingHomeownerResult,
  OnboardingHomeownerState,
  ProjectContext,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * UX-05: a homeowner says what they want to do and gets one first project, however often the
 * request is sent; the answers go to `request_brief`, never `brief`; a member with a project is not
 * asked. TEST FIXTURES only.
 */
const URL = '/api/v1/me/onboarding/homeowner';
let h: Harness;
let k: ReturnType<typeof conversationKit>;

const setFlag = (key: string, enabled: boolean) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify({ enabled })}::jsonb, 'test')
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const member = () => k.homeowner('Asha Rao', 'homeowner');
const state = async (token: string) =>
  OnboardingHomeownerState.parse(
    (await request(k.server()).get(URL).set(bearer(token)).expect(200)).body,
  );
const finish = (token: string, body: object) =>
  request(k.server()).post(URL).set(bearer(token)).send(body);
/** `GET /home-projects/:id` as a build that knows the answers reads it, or as one from before. */
const project = async (token: string, id: string, knows = true) => {
  const get = request(k.server()).get(`/api/v1/home-projects/${id}`).set(bearer(token));
  if (knows) void get.set(HEADER.clientFeatures, CLIENT_FEATURE.onboardingAnswers);
  return HomeProjectDetail.parse((await get.expect(200)).body);
};
const projectsOf = (userId: string) =>
  h.db.sql<
    { id: string; name: string; brief: unknown; request_brief: Record<string, unknown> | null }[]
  >`SELECT id, name, brief, request_brief FROM home_projects WHERE owner_user_id = ${userId}`;

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  k = conversationKit(h, '9874');
  await setFlag('features.plan_studio', true);
  await setFlag('features.mvx_onboarding_intent', true);
});
afterAll(async () => {
  await h?.close();
});

describe('homeowner onboarding', () => {
  it('is 404 while the switch is off', async () => {
    const m = await member();
    await setFlag('features.mvx_onboarding_intent', false);
    await request(k.server()).get(URL).set(bearer(m.token)).expect(404);
    await finish(m.token, { intent: 'redesign' }).expect(404);
    await setFlag('features.mvx_onboarding_intent', true);
    expect(await projectsOf(m.userId)).toHaveLength(0);
  });

  it('asks a new member, and needs only the intent', async () => {
    const m = await member();
    expect(await state(m.token)).toMatchObject({ needed: true, completed: false });
    const done = OnboardingHomeownerResult.parse(
      (await finish(m.token, { intent: 'redesign' }).expect(200)).body,
    );
    expect(done.landing).toBe('redesign');
    const rows = await projectsOf(m.userId);
    expect(rows).toEqual([
      { id: done.project_id, name: 'My home', brief: null, request_brief: null },
    ]);
    expect(await state(m.token)).toMatchObject({
      needed: false,
      completed: true,
      project_id: done.project_id,
      intent: 'redesign',
    });
  });

  it('keeps the answers beside the brief', async () => {
    const m = await member();
    const answers = {
      intent: 'plan',
      room: 'kitchen',
      city: 'Gurugram',
      pincode: '122011',
      budget_band: '5_to_15l',
    };
    const { project_id } = (await finish(m.token, answers).expect(200)).body;
    const detail = HomeProjectDetail.parse(
      (
        await request(k.server())
          .get(`/api/v1/home-projects/${project_id}`)
          .set(bearer(m.token))
          .expect(200)
      ).body,
    );
    expect(detail.brief).toBeNull();
    expect((await projectsOf(m.userId))[0]!.request_brief).toEqual({
      room_focus: 'kitchen',
      city: 'Gurugram',
      pincode: '122011',
      budget_band: '5_to_15l',
    });
  });

  it('shows the answers in the project the app reads, in ten of ten runs (AC-5)', async () => {
    const rooms = ['living', 'bedroom', 'kitchen', 'bathroom', 'whole_home'];
    const bands = ['under_5l', '5_to_15l', '15_to_40l', '40l_plus'];
    const cities = ['Gurugram', 'Jaipur', 'Pune'];
    for (let i = 0; i < 10; i++) {
      await h.valkey.flushdb();
      const m = await member();
      const told = {
        room: rooms[i % 5]!,
        budget_band: bands[i % 4]!,
        city: cities[i % 3]!,
        pincode: `1220${10 + i}`,
      };
      const { project_id } = (await finish(m.token, { intent: 'plan', ...told }).expect(200))
        .body as { project_id: string };
      const context = ProjectContext.parse(
        (
          await request(k.server())
            .get(`/api/v1/home-projects/${project_id}/context`)
            .set(bearer(m.token))
            .expect(200)
        ).body,
      );
      expect(context.request_brief).toEqual({
        // The whole home is no one room: the brief names no room, and the answer itself is kept.
        ...(told.room === 'whole_home' ? {} : { room_focus: told.room }),
        budget_band: told.budget_band,
        pincode: told.pincode,
      });
      expect(context.place?.city).toBe(told.city);
      expect((await project(m.token, project_id)).onboarding_answers).toEqual(told);
      expect((await state(m.token)).answers.room).toBe(told.room);
    }
  }, 30_000);

  it('gives the answers on the project to its owner and editors, and only to a build that knows them', async () => {
    const m = await member();
    const told = { room: 'kitchen', city: 'Jaipur', pincode: '122011', budget_band: '5_to_15l' };
    const { project_id } = (await finish(m.token, { intent: 'plan', ...told }).expect(200))
      .body as { project_id: string };
    expect(await project(m.token, project_id, false)).not.toHaveProperty('onboarding_answers');
    for (const role of ['editor', 'commenter', 'viewer', 'professional']) {
      const other = await member();
      await h.db.sql`INSERT INTO project_members (project_id, user_id, role, status, invited_by)
                     VALUES (${project_id}, ${other.userId}, ${role}, 'active', ${m.userId})`;
      const seen = await project(other.token, project_id);
      if (role === 'editor') expect(seen.onboarding_answers).toEqual(told);
      else expect(seen).not.toHaveProperty('onboarding_answers');
    }
    const stranger = await member();
    await request(k.server())
      .get(`/api/v1/home-projects/${project_id}`)
      .set(bearer(stranger.token))
      .set(HEADER.clientFeatures, CLIENT_FEATURE.onboardingAnswers)
      .expect(404);
    // The city goes with the switch, as on the context; the rest are HZ-09's too and stay.
    await setFlag('features.mvx_onboarding_intent', false);
    expect((await project(m.token, project_id)).onboarding_answers).toEqual({
      ...told,
      city: null,
    });
    await setFlag('features.mvx_onboarding_intent', true);
    // Nothing said: no field at all.
    const quiet = await member();
    const { project_id: bare } = (await finish(quiet.token, { intent: 'plan' }).expect(200))
      .body as { project_id: string };
    expect(await project(quiet.token, bare)).not.toHaveProperty('onboarding_answers');
  });

  it('gives the project context the typed city only while the switch is on', async () => {
    const m = await member();
    const { project_id } = (
      await finish(m.token, {
        intent: 'plan',
        room: 'kitchen',
        city: 'Gurugram',
        pincode: '122011',
      }).expect(200)
    ).body as { project_id: string };
    const read = async () =>
      ProjectContext.parse(
        (
          await request(k.server())
            .get(`/api/v1/home-projects/${project_id}/context`)
            .set(bearer(m.token))
            .expect(200)
        ).body,
      );
    const context = await read();
    expect(context.request_brief).toEqual({ room_focus: 'kitchen', pincode: '122011' });
    expect(context.place).toEqual({ city: 'Gurugram', pincode_area: '122' });
    await setFlag('features.mvx_onboarding_intent', false);
    // The answers themselves are HZ-09's too and stay; only the city typed here goes with the switch.
    const off = await read();
    expect(off.request_brief).toEqual({ room_focus: 'kitchen', pincode: '122011' });
    expect(off.place).toEqual({ pincode_area: '122' });
    await setFlag('features.mvx_onboarding_intent', true);
  });

  it('makes one project for three tries at once and three more after', async () => {
    const m = await member();
    const body = { intent: 'professional', room: 'whole_home' };
    const first = await Promise.all([1, 2, 3].map(() => finish(m.token, body)));
    for (let i = 0; i < 3; i++) first.push(await finish(m.token, body));
    expect(first.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(new Set(first.map((r) => OnboardingHomeownerResult.parse(r.body).project_id)).size).toBe(
      1,
    );
    expect(await projectsOf(m.userId)).toHaveLength(1);
  });

  it('changes the same project later, clears on null and leaves HZ-09 fields alone', async () => {
    const m = await member();
    const { project_id } = (
      await finish(m.token, { intent: 'plan', room: 'living', city: 'Pune' }).expect(200)
    ).body;
    await h.db.sql`UPDATE home_projects
                      SET request_brief = request_brief || '{"timeline":"exploring"}'::jsonb
                    WHERE id = ${project_id}`;
    await finish(m.token, { intent: 'inspiration', room: 'bedroom', city: null }).expect(200);
    const rows = await projectsOf(m.userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.request_brief).toEqual({ room_focus: 'bedroom', timeline: 'exploring' });
    expect((await state(m.token)).intent).toBe('inspiration');
  });

  it('does not ask a member who already has a project, and reuses it', async () => {
    const m = await member();
    const made = (
      await request(k.server())
        .post('/api/v1/home-projects')
        .set(bearer(m.token))
        .send({ name: 'Our flat' })
        .expect(201)
    ).body.id;
    expect(await state(m.token)).toMatchObject({
      needed: false,
      completed: false,
      project_id: made,
    });
    const done = (await finish(m.token, { intent: 'moodboard' }).expect(200)).body;
    expect(done.project_id).toBe(made);
    expect(await projectsOf(m.userId)).toHaveLength(1);
  });

  it('refuses a bad pincode and a member who is not a homeowner', async () => {
    const m = await member();
    const bad = await finish(m.token, { intent: 'plan', pincode: '012' });
    expect(bad.status).toBe(400);
    expect(errorOf(bad.body).code).toBe('VALIDATION_FAILED');
    const pro = await k.verifiedPro('Meera Shah');
    const res = await finish(pro.token, { intent: 'plan' });
    expect(res.status).toBe(403);
    expect(errorOf(res.body).code).toBe('ROLE_NOT_HELD');
    expect(await projectsOf(pro.userId)).toHaveLength(0);
  });
});
