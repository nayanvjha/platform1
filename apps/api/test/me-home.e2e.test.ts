import { createHash, randomUUID } from 'node:crypto';
import {
  ApprovalInbox,
  CLIENT_FEATURE,
  ErrorEnvelope,
  HEADER,
  HOME_BLOCKS_DEFAULT,
  HomeProjectDetail,
  MeHome,
  MeHomeMore,
  NotificationList,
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

  it('088: shows the newest progress photo, never a fault, and only to a client that reads it', async () => {
    const photo = async (minutes: number, target: { line?: string; issue?: string }) => {
      const id = randomUUID();
      const key = `e2e/${id}.jpg`;
      await h.db.sql`
        INSERT INTO files (id, owner_user_id, purpose, visibility, storage_key, mime, size_bytes, width, height, sha256,
                           variants, scan_status, moderation_status, exif_stripped, upload_completed_at, source_kind)
        VALUES (${id}, ${pro.userId}, 'project_evidence', 'private', ${key}, 'image/jpeg', 2048, 2000, 1500,
                ${createHash('sha256').update(id).digest('hex')},
                ${JSON.stringify({ original: key, display: key, thumb: key })}::jsonb, 'clean', 'not_applicable', true,
                now(), 'user_upload')`;
      await h.db.sql`
        INSERT INTO project_evidence (project_id, line_key, issue_id, role, file_id, uploaded_by_user_id, created_at)
        VALUES (${jobId}, ${target.line ?? null}, ${target.issue ?? null}, ${target.issue ? 'report' : null},
                ${id}, ${pro.userId}, now() + make_interval(mins => ${minutes}))`;
      return id;
    };
    const jobWith = async (features?: string) => {
      const req = request(server()).get(`${API}/me/home`).set(bearer(pro.token));
      if (features) void req.set(HEADER.clientFeatures, features);
      return ok(MeHome.parse((await req.expect(200)).body).jobs).items[0]!;
    };
    expect((await jobWith(CLIENT_FEATURE.jobPhoto)).image).toBeNull();
    await photo(1, { line: randomUUID() });
    const newest = await photo(2, { line: randomUUID() });
    const [issue] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM project_issues WHERE project_id = ${jobId} LIMIT 1`;
    await photo(3, { issue: issue!.id });
    expect((await jobWith(CLIENT_FEATURE.jobPhoto)).image).toMatchObject({ file_id: newest });
    // An installed app refuses a key it does not know, so it gets none.
    expect(await jobWith()).not.toHaveProperty('image');
    await h.db.sql`DELETE FROM project_evidence WHERE project_id = ${jobId}`;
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

describe('GET /me/home/more, professional Home (088, 016)', () => {
  const more = async (token: string) =>
    MeHomeMore.parse((await as(token).get('/me/home/more').expect(200)).body);
  const people = async () => ok((await more(pro.token)).professionals).items.map((c) => c.id);
  let carpenter: Member & { proId: string };

  beforeAll(async () => {
    carpenter = await conversationKit(h, '9644').verifiedPro('Rohit Sethi');
  });

  it('answers a professional only', async () => {
    await as(ho.token).get('/me/home/more').expect(403);
    await request(server()).get(`${API}/me/home/more`).expect(401);
  });

  it('lists what the client has not answered, the same as the approvals page', async () => {
    const sent = ok((await more(pro.token)).sent);
    const page = ApprovalInbox.parse((await as(pro.token).get('/me/approvals').expect(200)).body);
    expect(sent.items).toEqual([
      expect.objectContaining({
        kind: 'estimate',
        job_id: jobId,
        version: 1,
        job_title: 'Kitchen',
      }),
    ]);
    expect(sent.items).toEqual(page.open);
    expect(sent.total).toBe(page.open!.length);
    // Somebody else's job is nobody else's wait.
    expect(ok((await more(carpenter.token)).sent)).toEqual({ status: 'ok', items: [], total: 0 });
  });

  it('turns the sent list off with the project record', async () => {
    await setting('features.project_record', { enabled: false });
    expect((await more(pro.token)).sent).toEqual({ status: 'off' });
    await setting('features.project_record', { enabled: true });
  });

  it('lists a shared brief until the thread is read, and never across a block', async () => {
    const [conv] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM conversations WHERE homeowner_user_id = ${ho.userId}
         AND professional_id = ${pro.proId}`;
    const shareId = randomUUID();
    await h.db.sql`
      INSERT INTO enquiry_project_shares (id, conversation_id, project_id, shared_by, project_name, brief)
      VALUES (${shareId}, ${conv!.id}, ${homeId}, ${ho.userId}, 'Rao residence', '{}'::jsonb)`;
    const [msg] = await h.db.sql<{ id: string }[]>`
      INSERT INTO messages (conversation_id, sender_user_id, kind, body, card, client_msg_id, created_at)
      VALUES (${conv!.id}, ${ho.userId}, 'project_share', 'Priya shared a project',
              ${JSON.stringify({ type: 'project_share', share_id: shareId, project_name: 'Rao residence', items: [{ kind: 'brief' }] })}::jsonb,
              ${randomUUID()}, clock_timestamp())
      RETURNING id`;
    const briefs = async () => ok((await more(pro.token)).briefs);
    expect(await briefs()).toMatchObject({
      total: 1,
      items: [
        {
          share_id: shareId,
          conversation_id: conv!.id,
          project_name: 'Rao residence',
          homeowner_first_name: 'Priya',
          has_brief: true,
        },
      ],
    });
    expect(ok((await more(carpenter.token)).briefs).total).toBe(0);
    await h.db.sql`
      INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${ho.userId}, ${pro.userId})`;
    expect((await briefs()).total).toBe(0);
    await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${ho.userId}`;
    await h.db.sql`
      UPDATE conversations SET professional_last_read_message_id = ${msg!.id} WHERE id = ${conv!.id}`;
    expect((await briefs()).total).toBe(0);
  });

  it('names the other professional on a shared project, never the caller', async () => {
    expect(await people()).toEqual([]);
    await h.db.sql`
      INSERT INTO project_members (project_id, user_id, role, status, invited_by, responded_at)
      VALUES (${homeId}, ${carpenter.userId}, 'professional', 'active', ${ho.userId}, now())`;
    expect(await people()).toEqual([carpenter.proId]);
    // Both ways round: the carpenter sees the professional, who is a member and has the job too.
    expect(ok((await more(carpenter.token)).professionals).items.map((c) => c.id)).toEqual([
      pro.proId,
    ]);
  });

  it('leaves out a professional across a block, or whose profile is not public', async () => {
    for (const [from, to] of [
      [pro.userId, carpenter.userId],
      [carpenter.userId, pro.userId],
    ] as const) {
      await h.db.sql`INSERT INTO blocks (blocker_user_id, blocked_user_id) VALUES (${from}, ${to})`;
      expect(await people()).toEqual([]);
      await h.db.sql`DELETE FROM blocks WHERE blocker_user_id = ${from}`;
    }
    await h.db
      .sql`UPDATE professionals SET verification_status = 'pending' WHERE id = ${carpenter.proId}`;
    expect(await people()).toEqual([]);
    await h.db
      .sql`UPDATE professionals SET verification_status = 'verified' WHERE id = ${carpenter.proId}`;
    expect(await people()).toEqual([carpenter.proId]);
  });

  it('forgets a professional who left the project', async () => {
    await h.db.sql`
      UPDATE project_members SET status = 'left' WHERE project_id = ${homeId} AND user_id = ${carpenter.userId}`;
    expect(await people()).toEqual([]);
  });
});

describe('GET /notifications, the project a notice is about (078)', () => {
  const list = async (token: string, knows = true) =>
    NotificationList.parse(
      (
        await request(server())
          .get(`${API}/notifications?limit=50`)
          .set(bearer(token))
          .set(knows ? { [HEADER.clientFeatures]: CLIENT_FEATURE.noticeProject } : {})
          .expect(200)
      ).body,
    ).data;
  const subjects = async () => {
    const [conv] = await h.db.sql<{ id: string }[]>`
      SELECT conversation_id AS id FROM projects WHERE id = ${jobId}`;
    const [review] = await h.db.sql<{ id: string }[]>`
      SELECT id FROM plan_reviews WHERE plan_id = ${planId}`;
    return {
      home_project: homeId,
      home_plan: planId,
      plan_review: review!.id,
      project: jobId,
      conversation: conv!.id,
    };
  };
  const notify = async (userId: string) => {
    await h.db.sql`DELETE FROM notifications WHERE user_id = ${userId}`;
    for (const [type, id] of Object.entries(await subjects()))
      await h.db.sql`
        INSERT INTO notifications (user_id, event_code, event_group, title, entity_type, entity_id)
        VALUES (${userId}, 'NTF-90', 'messages', ${type}, ${type}, ${id})`;
    await h.db.sql`
      INSERT INTO notifications (user_id, event_code, event_group, title)
      VALUES (${userId}, 'NTF-01', 'security', 'none')`;
  };
  const byTitle = (rows: Awaited<ReturnType<typeof list>>) =>
    Object.fromEntries(rows.map((r) => [r.title, r.home_project?.name ?? null]));

  it('names the project on every kind of row about it, and none on the rest', async () => {
    await notify(ho.userId);
    const rows = await list(ho.token);
    expect(byTitle(rows)).toEqual({
      home_project: 'Rao residence',
      home_plan: 'Rao residence',
      plan_review: 'Rao residence',
      project: 'Rao residence',
      conversation: 'Rao residence',
      none: null,
    });
    expect(rows.find((r) => r.title === 'project')!.home_project!.id).toBe(homeId);
  });

  it('never names a project the reader cannot see', async () => {
    await notify(stranger.userId);
    const rows = await list(stranger.token);
    expect(rows).toHaveLength(6);
    expect(rows.every((r) => r.home_project === null)).toBe(true);
  });

  it('leaves the key out for a build that does not know it', async () => {
    const rows = await list(ho.token, false);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => !('home_project' in r))).toBe(true);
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
