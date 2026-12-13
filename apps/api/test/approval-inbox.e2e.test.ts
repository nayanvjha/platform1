import { randomUUID } from 'node:crypto';
import { ApprovalInbox, Estimate, MilestoneList, Project } from '@tatva/contracts';
import { MILESTONE_CONFIRM_WORDING_VERSION } from '@tatva/core';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CONV, conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * Design parity P2.17 (screen 073): `GET /me/approvals`, one inbox over the existing approval
 * sources. Sent estimates and submitted milestones wait on the homeowner and are open requests for
 * the professional; recorded decisions come from the approvals record, including a job with no home
 * project. Each source keeps its own switch; a stranger sees nothing of the pair's job.
 */

let h: Harness;
type Member = { token: string; userId: string };
let ho: Member;
let pro: Member & { proId: string };
let stranger: Member;
let conv: string;

const server = () => h.app.getHttpServer();
const API = '/api/v1';

const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

const call = (method: 'get' | 'post' | 'put', path: string, token: string, body?: object) => {
  const r = request(server())[method](`${API}${path}`).set(bearer(token));
  return body === undefined ? r : r.send(body);
};

const inbox = async (token: string) => {
  const res = await call('get', '/me/approvals', token);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return ApprovalInbox.parse(res.body);
};

async function day(n: number): Promise<string> {
  const [r] = await h.db.sql<{ d: string }[]>`
    SELECT to_char((now() AT TIME ZONE 'Asia/Kolkata')::date + ${n}::int, 'YYYY-MM-DD') AS d`;
  return r!.d;
}

const draft = async () => ({
  lines: [
    {
      room: 'Kitchen',
      kind: 'item',
      label: 'Base cabinets',
      quantity: 2,
      unit: 'nos',
      rate_paise: 50_000,
      spec: null,
      source: null,
    },
  ],
  payment_terms: 'Half before work starts, half at handover.',
  gst_mode: null,
  gst_rate_percent: null,
  milestones: [{ title: 'Carcass installed', planned_date: await day(10) }],
});

/** A job with version 1 sent, not yet answered. */
async function sent(): Promise<{ project: Project; v1: Estimate }> {
  const project = Project.parse(
    (
      await call('post', `/conversations/${conv}/projects`, pro.token, {
        title: 'Kitchen and living room',
      }).expect(201)
    ).body,
  );
  await call('put', `/projects/${project.id}/estimates/draft`, pro.token, await draft()).expect(
    200,
  );
  const v1 = Estimate.parse(
    (await call('post', `/projects/${project.id}/estimates/draft/send`, pro.token, {}).expect(200))
      .body,
  );
  return { project, v1 };
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 14 });
  const k = conversationKit(h, '9173');
  ho = await k.homeowner('Ananya Rao', 'homeowner');
  stranger = await k.homeowner('Sanjana Iyer', 'homeowner');
  pro = await k.verifiedPro('Meera Nair');
  await h.valkey.flushdb();
  await setting('features.project_record', { enabled: true });
  await setting('features.project_spine', { enabled: true });
  await h.db.sql`
    UPDATE settings SET value = value || '{"project_create_per_day":100,"estimate_send_per_hour":100}'::jsonb
     WHERE key = 'limits.rate'`;
  conv = (await k.enquire(ho.token, pro.proId)).conversation.id;
  await request(server())
    .post(`${CONV}/${conv}/messages`)
    .set(bearer(pro.token))
    .send({ body: 'Happy to help with this.', client_msg_id: randomUUID() })
    .expect(201);
}, 60_000);

afterAll(async () => {
  await h?.close();
});

beforeEach(async () => {
  await setting('features.project_record', { enabled: true });
  await setting('features.project_spine', { enabled: true });
  await h.db
    .sql`UPDATE projects SET status = 'cancelled', cancelled_at = now(), cancel_code = 'by_professional'
          WHERE status IN ('proposed', 'active')`;
});

describe('GET /me/approvals', () => {
  it('a sent estimate waits on the homeowner and is an open request for the professional', async () => {
    const { project, v1 } = await sent();
    const mine = await inbox(ho.token);
    expect(mine.side).toBe('homeowner');
    expect(mine.open).toEqual([]);
    expect(mine.waiting).toEqual([
      expect.objectContaining({
        kind: 'estimate',
        job_id: project.id,
        job_title: 'Kitchen and living room',
        counterpart_name: 'Meera Nair',
        version: 1,
        change: false,
        total_paise: v1.total_paise,
        milestone_id: null,
      }),
    ]);
    const theirs = await inbox(pro.token);
    expect(theirs.side).toBe('professional');
    expect(theirs.waiting).toEqual([]);
    expect(theirs.open?.map((i) => i.job_id)).toEqual([project.id]);
    expect(theirs.open?.[0]?.counterpart_name).toBe('Ananya Rao');
    const none = await inbox(stranger.token);
    expect(none.waiting).toEqual([]);
    expect(none.history?.some((r) => r.subject_id === project.id)).toBe(false);
  });

  it('an answered estimate leaves the lists and appears in the history with its job', async () => {
    const { project, v1 } = await sent();
    await call('post', `/projects/${project.id}/estimates/1/accept`, ho.token, {
      version: 1,
      total_paise: v1.total_paise,
    }).expect(200);
    const mine = await inbox(ho.token);
    expect(mine.waiting?.some((i) => i.kind === 'estimate' && i.job_id === project.id)).toBe(false);
    const row = mine.history?.find(
      (r) => r.subject_kind === 'estimate' && r.subject_id === project.id,
    );
    expect(row).toEqual(
      expect.objectContaining({
        decision: 'approved',
        subject_version: 1,
        scope: 'commercial',
        approver_name: 'Ananya Rao',
        approver_role: 'homeowner',
        place: 'Kitchen and living room',
        job_id: project.id,
      }),
    );
    // The job has no home project: the row is found through the seat, not the project.
    const [a] = await h.db.sql<{ home_project_id: string | null }[]>`
      SELECT home_project_id FROM approvals WHERE id = ${row!.id}`;
    expect(a!.home_project_id).toBeNull();
    const none = await inbox(stranger.token);
    expect(none.history?.some((r) => r.id === row!.id)).toBe(false);
  });

  it('a submitted milestone waits on the confirm; the confirm moves it to the history', async () => {
    const { project, v1 } = await sent();
    await call('post', `/projects/${project.id}/estimates/1/accept`, ho.token, {
      version: 1,
      total_paise: v1.total_paise,
    }).expect(200);
    const ms = MilestoneList.parse(
      (await call('get', `/projects/${project.id}/milestones`, ho.token).expect(200)).body,
    ).data;
    const mid = ms[0]!.id;
    await call('post', `/projects/${project.id}/milestones/${mid}/start`, pro.token, {}).expect(
      200,
    );
    const [f] = await h.db.sql<{ id: string }[]>`
      INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                         upload_completed_at)
      VALUES (${pro.userId}, 'project_evidence'::file_purpose, ${`project-evidence/${randomUUID()}.jpg`},
              'image/jpeg', 2000, 'clean', now())
      RETURNING id`;
    await call('post', `/projects/${project.id}/evidence`, pro.token, {
      file_id: f!.id,
      milestone_id: mid,
      caption: 'Carcass level checked',
    }).expect(201);
    await call('post', `/projects/${project.id}/milestones/${mid}/submit`, pro.token, {
      note: 'All carcasses fixed',
    }).expect(200);
    const waiting = (await inbox(ho.token)).waiting;
    expect(waiting).toEqual([
      expect.objectContaining({
        kind: 'milestone',
        job_id: project.id,
        milestone_id: mid,
        milestone_title: 'Carcass installed',
        total_paise: null,
      }),
    ]);
    expect((await inbox(pro.token)).open?.map((i) => i.milestone_id)).toEqual([mid]);
    await call('post', `/projects/${project.id}/milestones/${mid}/confirm`, ho.token, {
      wording_version: MILESTONE_CONFIRM_WORDING_VERSION,
    }).expect(200);
    const after = await inbox(ho.token);
    expect(after.waiting).toEqual([]);
    expect(after.history?.[0]).toEqual(
      expect.objectContaining({
        subject_kind: 'milestone',
        subject_id: mid,
        title: 'Carcass installed',
        job_id: project.id,
        milestone_id: mid,
      }),
    );
  });

  it('a cancelled job takes no decision', async () => {
    const { project } = await sent();
    await h.db.sql`
      UPDATE projects SET status = 'cancelled', cancelled_at = now(), cancel_code = 'by_professional'
       WHERE id = ${project.id}`;
    expect((await inbox(ho.token)).waiting).toEqual([]);
  });

  it('each source keeps its own switch; both off is 404', async () => {
    const { project, v1 } = await sent();
    await call('post', `/projects/${project.id}/estimates/1/accept`, ho.token, {
      version: 1,
      total_paise: v1.total_paise,
    }).expect(200);

    await setting('features.project_record', { enabled: false });
    const noJobs = await inbox(ho.token);
    expect(noJobs.waiting).toBeNull();
    expect(noJobs.open).toBeNull();
    expect(noJobs.history?.some((r) => r.subject_kind === 'estimate')).toBe(false);

    await setting('features.project_record', { enabled: true });
    await setting('features.project_spine', { enabled: false });
    const noRecord = await inbox(ho.token);
    expect(noRecord.history).toBeNull();
    expect(noRecord.waiting).toEqual([]);

    await setting('features.project_record', { enabled: false });
    const res = await call('get', '/me/approvals', ho.token);
    expect(res.status).toBe(404);
    expect(errorOf(res.body).code).toBe('NOT_FOUND');
  });
});
