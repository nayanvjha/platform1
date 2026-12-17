import { randomUUID } from 'node:crypto';
import {
  ErrorEnvelope,
  HEADER,
  Estimate,
  HomeProjectDetail,
  HomeProjectJobList,
  Project,
  SpineProjectList,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONV, conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * 104 V1 (option 1): `GET /home-projects/{id}/jobs` reports the viewer's own waiting count, and it
 * agrees with the count the job's own read gives the same viewer, because both come from one
 * formula. Without that agreement the project hub's badge and the job's badge drift apart and one
 * of them is lying.
 *
 * The privacy half matters as much. This list is **not** homeowner-only: `professional` passes
 * `view` in the project CAN table, and so do `editor`, `commenter` and `viewer`. A member who is
 * party to neither side of a job gets **null**, not 0, and the home project name never travels on
 * this row (the DEV-04 gate on `toProject` withholds it from the professional side, and a
 * professional can be reading this very list).
 *
 * The counts are made to differ per side on purpose: a sent estimate waits on the homeowner only,
 * one fixed snag was raised by the homeowner and two by the professional. A fixture where both
 * sides came out the same, or both came out zero, would pass while the side split was broken.
 */

let h: Harness;
type Member = { token: string; userId: string };
let ho: Member;
let pro: Member & { proId: string };
let bystander: Member;
let stranger: Member;
let homeId: string;
let jobId: string;

const server = () => h.app.getHttpServer();
const API = '/api/v1';
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;

/** This build's app: it names the extra job field it can read, as `client.ts` does. */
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

/** A member of the home project, through the real invite flow. */
async function join(who: Member, role: string) {
  const [u] = await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${who.userId}`;
  await as(ho.token)
    .post(`/home-projects/${homeId}/members`, { phone: u!.phone.slice(-10), role })
    .expect(201);
  const mine = SpineProjectList.parse((await as(who.token).get('/me/projects').expect(200)).body);
  await as(who.token)
    .post(`/me/project-invites/${mine.data.find((p) => p.id === homeId)!.invite_id}/accept`)
    .expect(200);
}

/**
 * A fixed snag on the job, written straight to the table. The formula reads only the project, the
 * status and who raised it; driving the raise, start and fix routes would add a fix-photo upload
 * and prove nothing more about the count.
 */
async function fixedSnag(raisedBy: string, ownerUserId: string) {
  // `project_issues_started_ck` requires `started_at` for any status but open, and
  // `project_issues_fixed_ck` requires `fixed_at` and `fixed_by_user_id` once it is fixed.
  await h.db.sql`
    INSERT INTO project_issues (project_id, kind, title, severity, owner_user_id,
                                raised_by_user_id, due_date, status, started_at, fixed_at,
                                fixed_by_user_id)
    VALUES (${jobId}, 'snag', 'Chipped laminate', 'minor', ${ownerUserId},
            ${raisedBy}, current_date, 'fixed', now(), now(), ${ownerUserId})`;
}

const jobsFor = async (token: string) =>
  HomeProjectJobList.parse((await as(token).get(`/home-projects/${homeId}/jobs`).expect(200)).body)
    .data;

const jobRead = async (token: string) =>
  Project.parse((await as(token).get(`/projects/${jobId}`).expect(200)).body);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  const k = conversationKit(h, '9641');
  ho = await k.homeowner('Priya Kapoor', 'homeowner');
  bystander = await k.homeowner('Kabir Das', 'homeowner');
  stranger = await k.homeowner('Neha Jain', 'homeowner');
  pro = await k.verifiedPro('Meera Nair');
  await h.valkey.flushdb();
  // `POST /home-projects` is behind `features.plan_studio` (`settings/keys.ts` `planFeatures`), and
  // answers 404 without it, which is how the first CI run failed in this beforeAll.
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
  // A member who passes `view` and is party to no job on this home project.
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
  Estimate.parse(
    (await as(pro.token).post(`/projects/${jobId}/estimates/draft/send`, {}).expect(200)).body,
  );
  // One fixed snag the homeowner raised, three the professional raised. The totals must differ as
  // well as the parts: at one each the homeowner's 1 need + 1 snag and the professional's 0 + 2 both
  // came to 2, and a swapped side would have passed.
  await fixedSnag(ho.userId, pro.userId);
  await fixedSnag(pro.userId, ho.userId);
  await fixedSnag(pro.userId, ho.userId);
  await fixedSnag(pro.userId, ho.userId);
}, 90_000);

afterAll(async () => {
  await h?.close();
});

describe('the waiting count on GET /home-projects/{id}/jobs (104 V1)', () => {
  it("gives the homeowner their own count, and it is the job read's count", async () => {
    const [row] = await jobsFor(ho.token);
    // review_estimate on the sent version, plus the one fixed snag they raised.
    expect(row!.waiting_count).toBe(2);
    expect(row!.waiting_count).toBe((await jobRead(ho.token)).waiting_count);
  });

  it("gives the professional their own count, and it is the job read's count", async () => {
    const [row] = await jobsFor(pro.token);
    // Nothing waits on them over the estimate; the three fixed snags they raised do.
    expect(row!.waiting_count).toBe(3);
    expect(row!.waiting_count).toBe((await jobRead(pro.token)).waiting_count);
  });

  it('counts different things for the two sides, from the same job', async () => {
    const [mine] = await jobsFor(ho.token);
    const [theirs] = await jobsFor(pro.token);
    const hoRead = await jobRead(ho.token);
    const proRead = await jobRead(pro.token);
    // Equal totals would hide a broken side split, so the fixture makes them differ, and the parts
    // are asserted too.
    expect(mine!.waiting_count).toBe(2);
    expect(theirs!.waiting_count).toBe(3);
    expect(hoRead.needs_me).toEqual(['review_estimate']);
    expect(proRead.needs_me).toEqual([]);
    expect(mine!.waiting_count).toBe(hoRead.waiting_count);
    expect(theirs!.waiting_count).toBe(proRead.waiting_count);
  });

  it('gives a member who is party to neither side no count at all, not zero', async () => {
    const [row] = await jobsFor(bystander.token);
    expect(row!.id).toBe(jobId);
    expect(row!.title).toBe('Kitchen');
    expect(row!.waiting_count).toBeNull();
  });

  it('never carries the home project name on a job row, for any viewer (FC-17, DEV-04)', async () => {
    for (const t of [ho.token, pro.token, bystander.token]) {
      for (const row of await jobsFor(t)) {
        expect(row).not.toHaveProperty('home_project_name');
      }
    }
    // And the job's own read still withholds it from the professional side.
    expect((await jobRead(pro.token)).home_project_name).toBeNull();
    expect((await jobRead(ho.token)).home_project_name).toBe('Rao residence');
  });

  it('still answers 404 to someone who is not on the home project at all', async () => {
    const res = await as(stranger.token).get(`/home-projects/${homeId}/jobs`);
    expect(res.status).toBe(404);
    expect(codeOf(res.body)).toBe('PROJECT_NOT_FOUND');
  });

  it('sends an already-installed build exactly the keys it had, with no header', async () => {
    // The real compatibility guard. A build that predates this change parses a job row with
    // `.strict()`, and `apps/mobile/src/lib/api/client.ts:151` turns an unknown key into a failed
    // read of the whole hub list, so the key must not appear unasked.
    const res = await request(server())
      .get(`${API}/home-projects/${homeId}/jobs`)
      .set(bearer(ho.token))
      .expect(200);
    const row = (res.body as { data: Record<string, unknown>[] }).data[0]!;
    expect(Object.keys(row).sort()).toEqual([
      'accepted_estimate_version',
      'id',
      'professional_name',
      'status',
      'title',
      'updated_at',
    ]);
  });

  it('007: the agreed total is the accepted version for both parties, and stays when a newer one is sent', async () => {
    const totals = async () => {
      const out: (number | null | undefined)[] = [];
      for (const t of [ho.token, pro.token, bystander.token]) {
        const res = await request(server())
          .get(`${API}/home-projects/${homeId}/jobs`)
          .set(bearer(t))
          .set(HEADER.jobFields, 'agreed_total_paise')
          .expect(200);
        out.push(HomeProjectJobList.parse(res.body).data[0]!.agreed_total_paise);
      }
      return out;
    };
    expect(await totals()).toEqual([null, null, null]);
    await h.db.sql`
      UPDATE projects SET accepted_estimate_version = 1, accepted_at = now() WHERE id = ${jobId}`;
    expect(await totals()).toEqual([100_000, 100_000, null]);
    await h.db.sql`
      INSERT INTO project_estimates (project_id, version, status, change_reason, subtotal_paise, total_paise, sent_at)
      VALUES (${jobId}, 2, 'sent', 'More cabinets', 900000, 900000, now())`;
    expect(await totals()).toEqual([100_000, 100_000, null]);
  });
});
