import { createHash, randomUUID } from 'node:crypto';
import {
  ErrorEnvelope,
  HEADER,
  HOME_BLOCKS_DEFAULT,
  HomeProjectDetail,
  MeHome,
  Project,
  SpineProjectList,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONV, conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * R-05-home: `GET /me/home`, the read behind screens 015, 016 and 017.
 *
 * What must hold, and why each test exists:
 * - **One definition of waiting.** The hero line, each project's pill and the Waiting on you list
 *   come from the same items, and their total equals the count the job's own read gives the same
 *   person. If these disagree, one of the numbers on the phone is lying.
 * - **Privacy.** The professional never receives the home project's name on a job or waiting row
 *   (DEV-04, FC-17 open); an invitation does not name its project before it is accepted; a member
 *   who is party to no job gets nothing from it; a plan's project is named only to people who can
 *   see that project.
 * - **The faces.** Jobs in progress is the professional's block only.
 *
 * The homeowner and professional totals are made to differ (a sent estimate waits on the homeowner,
 * one fixed snag was raised by the homeowner and three by the professional), so a swapped side
 * cannot pass.
 */

let h: Harness;
type Member = { token: string; userId: string };
let ho: Member;
let pro: Member & { proId: string };
let bystander: Member;
let stranger: Member;
let homeId: string;
let jobId: string;
let estimateTotal: number;
let planId: string;

const server = () => h.app.getHttpServer();
const API = '/api/v1';
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;

const as = (t: string) => ({
  get: (p: string) =>
    request(server()).get(`${API}${p}`).set(bearer(t)).set(HEADER.jobFields, 'waiting_count'),
  post: (p: string, b: object = {}) =>
    request(server())
      .post(`${API}${p}`)
      .set(bearer(t))
      .set('Idempotency-Key', randomUUID())
      .send(b),
  put: (p: string, b: object) => request(server()).put(`${API}${p}`).set(bearer(t)).send(b),
});

const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

const home = async (token: string) =>
  MeHome.parse((await as(token).get('/me/home').expect(200)).body);
const ok = <T extends { status: string }>(b: T) => {
  expect(b.status).toBe('ok');
  return b as Extract<T, { status: 'ok' }>;
};

const draft = () => ({
  lines: [
    {
      room: 'Kitchen',
      kind: 'item',
      label: 'Base cabinets',
      quantity: 2,
      unit: 'running_ft',
      rate_paise: 50_000,
      spec: null,
      source: null,
    },
  ],
  payment_terms: 'Half before work starts, half at handover.',
  gst_mode: null,
  gst_rate_percent: null,
});

async function invite(who: Member, role: string) {
  const [u] = await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${who.userId}`;
  await as(ho.token)
    .post(`/home-projects/${homeId}/members`, { phone: u!.phone.slice(-10), role })
    .expect(201);
}

async function join(who: Member, role: string) {
  await invite(who, role);
  const mine = SpineProjectList.parse((await as(who.token).get('/me/projects').expect(200)).body);
  await as(who.token)
    .post(`/me/project-invites/${mine.data.find((p) => p.id === homeId)!.invite_id}/accept`)
    .expect(200);
}

/** As in the job e2e: the formula reads the project, the status and who raised it. */
async function fixedSnag(raisedBy: string, ownerUserId: string) {
  await h.db.sql`
    INSERT INTO project_issues (project_id, kind, title, severity, owner_user_id,
                                raised_by_user_id, due_date, status, started_at, fixed_at,
                                fixed_by_user_id)
    VALUES (${jobId}, 'snag', 'Chipped laminate', 'minor', ${ownerUserId},
            ${raisedBy}, current_date, 'fixed', now(), now(), ${ownerUserId})`;
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  const k = conversationKit(h, '9643');
  ho = await k.homeowner('Priya Kapoor', 'homeowner');
  bystander = await k.homeowner('Kabir Das', 'homeowner');
  stranger = await k.homeowner('Neha Jain', 'homeowner');
  pro = await k.verifiedPro('Meera Nair');
  await h.valkey.flushdb();
  // Every switch this fixture or the route reads: `POST /home-projects` is behind plan_studio and
  // answers 404 without it (the #180 lesson).
  for (const f of ['features.plan_studio', 'features.project_spine', 'features.project_record'])
    await setting(f, { enabled: true });
  await h.db.sql`UPDATE settings SET value = '10'::jsonb WHERE key = 'projects.max_members'`;
  await h.db.sql`
    UPDATE settings SET value = value || '{"project_create_per_day":1000,"estimate_send_per_hour":100}'::jsonb
     WHERE key = 'limits.rate'`;

  homeId = HomeProjectDetail.parse(
    (await as(ho.token).post('/home-projects', { name: 'Rao residence' }).expect(201)).body,
  ).id;
  await join(pro, 'professional');
  await join(bystander, 'viewer');

  const conv = (await k.enquire(ho.token, pro.proId)).conversation.id;
  await request(server())
    .post(`${CONV}/${conv}/messages`)
    .set(bearer(pro.token))
    .send({ body: 'Happy to help with this.', client_msg_id: randomUUID() })
    .expect(201);
  jobId = Project.parse(
    (
      await as(pro.token)
        .post(`/conversations/${conv}/projects`, { title: 'Kitchen', home_project_id: homeId })
        .expect(201)
    ).body,
  ).id;
  await as(pro.token).put(`/projects/${jobId}/estimates/draft`, draft()).expect(200);
  await as(pro.token).post(`/projects/${jobId}/estimates/draft/send`, {}).expect(200);
  const [est] = await h.db.sql<{ total_paise: string }[]>`
    SELECT total_paise FROM project_estimates WHERE project_id = ${jobId} AND status = 'sent'`;
  estimateTotal = Number(est!.total_paise);

  await fixedSnag(ho.userId, pro.userId);
  await fixedSnag(pro.userId, ho.userId);
  await fixedSnag(pro.userId, ho.userId);
  await fixedSnag(pro.userId, ho.userId);

  // Continue: a plan of the homeowner's in the project, and a plan of the stranger's that claims
  // the same project, which the stranger cannot see.
  await h.db.sql`
    INSERT INTO home_plans (owner_user_id, title, project_id, updated_at)
    VALUES (${ho.userId}, 'Kitchen plan', ${homeId}, now()),
           (${stranger.userId}, 'My flat', ${homeId}, now())`;

  // 016's Waiting on you is mostly plan asks: the homeowner asks the professional to review the
  // Kitchen plan. The professional is an active member of the project, so this row may name it.
  const [plan] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM home_plans WHERE owner_user_id = ${ho.userId} AND title = 'Kitchen plan'`;
  planId = plan!.id;
  await h.db.sql`
    INSERT INTO home_plan_versions (plan_id, version, scene, findings, errors, warnings, status, created_by)
    VALUES (${planId}, 1, '{}'::jsonb, '[]'::jsonb, 0, 0, 'user_edited', ${ho.userId})`;
  await h.db.sql`
    INSERT INTO plan_reviews (plan_id, version, owner_user_id, reviewer_user_id,
                              reviewer_professional_id, scope, reviewer_name_snapshot,
                              geometry_fingerprint, request_expires_at)
    VALUES (${planId}, 1, ${ho.userId}, ${pro.userId}, ${pro.proId}, ARRAY['layout'],
            'Meera Nair', 'e2e', now() + interval '7 days')`;
}, 90_000);

afterAll(async () => {
  await h?.close();
});

describe('GET /me/home access', () => {
  it('needs a session', async () => {
    const res = await request(server()).get(`${API}/me/home`).expect(401);
    expect(codeOf(res.body)).toBe('UNAUTHENTICATED');
  });
});

describe('GET /me/home, homeowner face (015)', () => {
  it('reads in the reference order with no Jobs block', async () => {
    const b = await home(ho.token);
    expect(b.face).toBe('homeowner');
    expect(b.order).toEqual(HOME_BLOCKS_DEFAULT.homeowner);
    expect(b.jobs).toEqual({ status: 'off' });
  });

  it("totals waiting exactly as the job's own read does, and the project pill agrees", async () => {
    const b = await home(ho.token);
    const job = Project.parse((await as(ho.token).get(`/projects/${jobId}`).expect(200)).body);
    const waiting = ok(b.waiting);
    expect(job.waiting_count).toBeGreaterThan(0);
    expect(waiting.total).toBe(job.waiting_count);
    const row = ok(b.projects).items.find((p) => p.id === homeId)!;
    expect(row.waiting_count).toBe(waiting.total);
  });

  it('lists the estimate with its amount and project, and the snag raised by the homeowner', async () => {
    const items = ok((await home(ho.token)).waiting).items;
    expect(items).toContainEqual(
      expect.objectContaining({
        kind: 'review_estimate',
        subject_id: jobId,
        amount_paise: estimateTotal,
        home_project: { id: homeId, name: 'Rao residence' },
      }),
    );
    expect(items).toContainEqual(
      expect.objectContaining({ kind: 'check_snags', count: 1, subject_id: jobId }),
    );
  });

  it('continues the homeowner plan with its project named', async () => {
    const items = ok((await home(ho.token)).continue).items;
    expect(items).toContainEqual(
      expect.objectContaining({
        kind: 'plan',
        title: 'Kitchen plan',
        home_project: { id: homeId, name: 'Rao residence' },
      }),
    );
  });
});

describe('GET /me/home, the picture on a Continue card', () => {
  const file = async (moderation: 'approved' | 'removed') => {
    const id = randomUUID();
    const key = `e2e/${id}.jpg`;
    await h.db.sql`
      INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                         variants, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
      VALUES (${id}, ${ho.userId}, 'ai_input', 'private', ${key}, 'image/jpeg', 2048, 2000, 1500,
              ${createHash('sha256').update(id).digest('hex')},
              ${JSON.stringify({ original: key, display: key, thumb: key })}::jsonb, 'clean', ${moderation}, true, now(), 'user_upload')`;
    return id;
  };

  it('shows the photo a room design started from, and none that moderation removed', async () => {
    await setting('features.design_studio', { enabled: true });
    const [good, bad] = [await file('approved'), await file('removed')];
    const made = await h.db.sql<{ id: string }[]>`
      INSERT INTO design_projects (owner_user_id, title, room_type, kind, source_file_id, updated_at)
      VALUES (${ho.userId}, 'Seen', 'living', 'workspace', ${good}, now() + interval '2 minutes'),
             (${ho.userId}, 'Held', 'living', 'workspace', ${bad}, now() + interval '1 minute')
      RETURNING id`;
    const items = ok((await home(ho.token)).continue).items;
    const of = (title: string) => items.find((i) => i.title === title)!;
    expect(of('Seen').image).toMatchObject({ file_id: good });
    expect(of('Held').image).toBeNull();
    await h.db.sql`DELETE FROM design_projects WHERE id = ANY(${made.map((m) => m.id)})`;
    await setting('features.design_studio', { enabled: false });
  });
});

describe('GET /me/home, professional face (016)', () => {
  it('puts Jobs in progress after Continue and lists the job with its client', async () => {
    const b = await home(pro.token);
    expect(b.face).toBe('professional');
    expect(b.order.slice(0, 2)).toEqual(['continue', 'jobs']);
    const jobs = ok(b.jobs);
    expect(jobs.total).toBe(1);
    expect(jobs.items[0]).toEqual(
      expect.objectContaining({ id: jobId, title: 'Kitchen', client_first_name: 'Priya' }),
    );
  });

  it("totals the professional's own side, which differs from the homeowner's", async () => {
    const b = await home(pro.token);
    const job = Project.parse((await as(pro.token).get(`/projects/${jobId}`).expect(200)).body);
    // The job's own badge, plus the one plan review asked of the professional.
    expect(ok(b.waiting).total - 1).toBe(job.waiting_count);
    expect(job.waiting_count).not.toBe(ok((await home(ho.token)).waiting).total);
  });

  it('lists the plan review asked of the professional, opening the plan', async () => {
    const waiting = ok((await home(pro.token)).waiting);
    expect(waiting.items).toContainEqual(
      expect.objectContaining({
        kind: 'plan_review',
        // The phone opens /plans/review/[id] with this: the plan, not the review.
        subject_id: planId,
        actor_first_name: 'Priya',
        job_title: null,
        home_project: { id: homeId, name: 'Rao residence' },
        amount_paise: null,
      }),
    );
  });

  it('never names the home project on a job or waiting row (DEV-04)', async () => {
    const b = await home(pro.token);
    expect(JSON.stringify(ok(b.jobs))).not.toContain('Rao residence');
    // Job rows only: a plan ask may name a project the professional is a member of (above).
    const jobRows = ok(b.waiting).items.filter((i) => i.job_title !== null);
    expect(jobRows.length).toBeGreaterThan(0);
    expect(jobRows.every((i) => i.home_project === null && i.amount_paise === null)).toBe(true);
  });
});

describe('GET /me/home, people with no part in the job', () => {
  it('gives a viewer member nothing from the job', async () => {
    const b = await home(bystander.token);
    expect(ok(b.waiting).total).toBe(0);
    expect(ok(b.projects).items.map((p) => p.id)).toContain(homeId);
  });

  it("never names a project the caller cannot see, even on the caller's own plan", async () => {
    const b = await home(stranger.token);
    expect(ok(b.projects).total).toBe(0);
    expect(ok(b.continue).items).toContainEqual(
      expect.objectContaining({ kind: 'plan', title: 'My flat', home_project: null }),
    );
    expect(JSON.stringify(b)).not.toContain('Rao residence');
  });

  it('shows an invitation by first name without naming the project', async () => {
    await invite(stranger, 'viewer');
    const b = await home(stranger.token);
    const waiting = ok(b.waiting);
    expect(waiting.items).toContainEqual(
      expect.objectContaining({
        kind: 'invite',
        subject_id: homeId,
        actor_first_name: 'Priya',
        home_project: null,
      }),
    );
    expect(waiting.total).toBe(1);
    expect(JSON.stringify(b)).not.toContain('Rao residence');
  });
});

describe('GET /me/home block order (home.blocks)', () => {
  it('follows the setting, and falls back to the reference order when it does not parse', async () => {
    await setting('home.blocks', { homeowner: ['saved', 'continue'], professional: ['jobs'] });
    expect((await home(ho.token)).order).toEqual(['saved', 'continue']);
    await setting('home.blocks', { homeowner: 'not a list' });
    expect((await home(ho.token)).order).toEqual(HOME_BLOCKS_DEFAULT.homeowner);
  });
});
