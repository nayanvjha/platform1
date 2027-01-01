import { randomUUID } from 'node:crypto';
import {
  CLIENT_FEATURE,
  Estimate,
  HEADER,
  MilestoneDetail,
  MilestoneList,
  MilestoneOwnerChoices,
  MessageList,
  Project,
  type ProjectEventCardPayload,
} from '@tatva/contracts';
import { MILESTONE_CONFIRM_WORDING_VERSION } from '@tatva/core';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CONV, conversationKit, errorOf } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { setWebSignin, webSignIn, webWrite, WEB_ORIGIN } from './web-member';

/**
 * Scenario 2 W4.04 agreed milestones (PR-2). The professional proposes milestones in the estimate
 * draft; accepting the estimate makes them the agreed timeline. The professional starts, adds photos,
 * submits and moves dates with a reason; the homeowner confirms (an approvals row). Every route is
 * tried by the wrong seat and a stranger (NOT_FOUND). AC-01 to AC-09 and AC-11; AC-10 (erasure) is in
 * apps/worker/test/deletion-diff.test.ts.
 */

let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let ho: Member;
let pro: Member & { proId: string };
let strangerHo: Member;
let conv: string;

const server = () => h.app.getHttpServer();
const err = (res: { body: unknown }) => errorOf(res.body);
const DRAWS = { [HEADER.messageKinds]: 'brief,document,project_event' };
const API = '/api/v1';

const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;

const call = (method: 'get' | 'post' | 'put', path: string, token: string, body?: object) => {
  const r = request(server())[method](`${API}${path}`).set(bearer(token)).set(DRAWS);
  return body === undefined ? r : r.send(body);
};

/** `n` days from today in India, `YYYY-MM-DD`. */
async function day(n: number): Promise<string> {
  const [r] = await h.db.sql<{ d: string }[]>`
    SELECT to_char((now() AT TIME ZONE 'Asia/Kolkata')::date + ${n}::int, 'YYYY-MM-DD') AS d`;
  return r!.d;
}

const line = { room: 'Kitchen', kind: 'item', label: 'Base cabinets', quantity: 2, unit: 'nos' };
const draft = (milestones?: object[], rate = 50_000) => ({
  lines: [{ ...line, rate_paise: rate, spec: null, source: null }],
  payment_terms: 'Half before work starts, half at handover.',
  gst_mode: null,
  gst_rate_percent: null,
  ...(milestones === undefined ? {} : { milestones }),
});

async function closeOpen() {
  await h.db
    .sql`UPDATE projects SET status = 'cancelled', cancelled_at = now(), cancel_code = 'by_professional'
                  WHERE status IN ('proposed', 'active')`;
}

async function three() {
  return [
    {
      title: 'Carcass installed',
      planned_date: await day(10),
      agreed_condition: 'Carcass installed in kitchen and checked level',
      agreed_amount_paise: 30_000,
    },
    { title: 'Shutters fitted', planned_date: await day(20), agreed_amount_paise: 30_000 },
    { title: 'Handover', planned_date: await day(30) },
  ];
}

/** A job with three milestones accepted (v1 total 100,000 paise). */
async function agreed(): Promise<{ project: Project; ms: MilestoneList['data'] }> {
  const res = await call('post', `/conversations/${conv}/projects`, pro.token, {
    title: 'Kitchen',
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const project = Project.parse(res.body);
  await call(
    'put',
    `/projects/${project.id}/estimates/draft`,
    pro.token,
    draft(await three()),
  ).expect(200);
  const v1 = Estimate.parse(
    (await call('post', `/projects/${project.id}/estimates/draft/send`, pro.token, {}).expect(200))
      .body,
  );
  await call('post', `/projects/${project.id}/estimates/1/accept`, ho.token, {
    version: 1,
    total_paise: v1.total_paise,
  }).expect(200);
  const ms = MilestoneList.parse(
    (await call('get', `/projects/${project.id}/milestones`, ho.token).expect(200)).body,
  ).data;
  return { project, ms };
}

const act = (pid: string, mid: string, action: string, token: string, body: object = {}) =>
  call('post', `/projects/${pid}/milestones/${mid}/${action}`, token, body);

async function photo(owner: string, purpose = 'project_evidence') {
  const [f] = await h.db.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, purpose, storage_key, mime, size_bytes, scan_status,
                       upload_completed_at)
    VALUES (${owner}, ${purpose}::file_purpose, ${`project-evidence/${randomUUID()}.jpg`}, 'image/jpeg',
            2000, 'clean', now())
    RETURNING id`;
  return f!.id;
}

/** MVP-T16: a web member session for an existing test member (same user, signed in on the web). */
async function webOf(m: { userId: string }) {
  const [u] = await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${m.userId}`;
  return webSignIn(h, u!.phone.slice(3));
}

async function submitted(pid: string, mid: string) {
  await act(pid, mid, 'start', pro.token).expect(200);
  await call('post', `/projects/${pid}/evidence`, pro.token, {
    file_id: await photo(pro.userId),
    milestone_id: mid,
    caption: 'Carcass level checked',
  }).expect(201);
  await act(pid, mid, 'submit', pro.token, { note: 'All carcasses fixed' }).expect(200);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 15 });
  k = conversationKit(h, '9204');
  ho = await k.homeowner('Priya Kapoor', 'homeowner');
  strangerHo = await k.homeowner('Sanjana Iyer', 'homeowner');
  pro = await k.verifiedPro('Ankit Sharma');
  await setting('features.project_record', { enabled: true });
  await h.db
    .sql`UPDATE settings SET value = value || '{"project_create_per_day":100}'::jsonb WHERE key = 'limits.rate'`;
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
  await closeOpen();
});

describe('milestones in the estimate draft', () => {
  it('AC-01 refuses amounts that sum above the total, and saves nothing', async () => {
    const res0 = await call('post', `/conversations/${conv}/projects`, pro.token, {
      title: 'Kitchen',
    });
    const id = Project.parse(res0.body).id;
    const ms = await three();
    ms[2] = { ...ms[2]!, agreed_amount_paise: 50_000 };
    const res = await call('put', `/projects/${id}/estimates/draft`, pro.token, draft(ms));
    expect(res.status).toBe(400);
    expect(err(res).code).toBe('VALIDATION_FAILED');
    expect(JSON.stringify(err(res).details)).toContain('amounts_over_total');
    const rows = await h.db.sql`SELECT 1 FROM project_estimate_milestones WHERE project_id = ${id}`;
    expect(rows).toHaveLength(0);
    const lines = await h.db.sql`SELECT 1 FROM project_estimate_lines WHERE project_id = ${id}`;
    expect(lines).toHaveLength(0);
  });

  it('refuses dates out of order, and a date before the send date at send', async () => {
    const id = Project.parse(
      (await call('post', `/conversations/${conv}/projects`, pro.token, { title: 'Kitchen' })).body,
    ).id;
    const ms = await three();
    const res = await call(
      'put',
      `/projects/${id}/estimates/draft`,
      pro.token,
      draft([ms[1]!, ms[0]!]),
    );
    expect(JSON.stringify(err(res).details)).toContain('dates_out_of_order');
    await call(
      'put',
      `/projects/${id}/estimates/draft`,
      pro.token,
      draft([{ title: 'Demolition', planned_date: await day(-1) }]),
    ).expect(200);
    const sent = await call('post', `/projects/${id}/estimates/draft/send`, pro.token, {});
    expect(sent.status).toBe(400);
    expect(JSON.stringify(err(sent).details)).toContain('date_before_send');
  });

  it('leaves the milestones as they are when an older app sends no milestones', async () => {
    const id = Project.parse(
      (await call('post', `/conversations/${conv}/projects`, pro.token, { title: 'Kitchen' })).body,
    ).id;
    await call('put', `/projects/${id}/estimates/draft`, pro.token, draft(await three())).expect(
      200,
    );
    const e = Estimate.parse(
      (await call('put', `/projects/${id}/estimates/draft`, pro.token, draft()).expect(200)).body,
    );
    expect(e.milestones.map((m) => m.title)).toEqual([
      'Carcass installed',
      'Shutters fitted',
      'Handover',
    ]);
  });

  it('refuses payment details in a condition (screened)', async () => {
    const id = Project.parse(
      (await call('post', `/conversations/${conv}/projects`, pro.token, { title: 'Kitchen' })).body,
    ).id;
    const res = await call(
      'put',
      `/projects/${id}/estimates/draft`,
      pro.token,
      draft([
        {
          title: 'Advance',
          planned_date: await day(5),
          agreed_condition: 'Send to ankit@okhdfc or call 9876543210',
        },
      ]),
    );
    expect(res.status).toBe(422);
    expect(err(res).code).toBe('BLOCKED_TEXT');
  });
});

describe('the agreed timeline', () => {
  it('AC-02 copies three milestones on accept with planned equal to due', async () => {
    const { ms } = await agreed();
    expect(ms).toHaveLength(3);
    for (const m of ms) {
      expect(m.status).toBe('planned');
      expect(m.due_date).toBe(m.planned_date);
      expect(m.slip).toEqual({ moves: 0, days: 0 });
    }
    expect(ms[0]!.agreed_condition).toBe('Carcass installed in kitchen and checked level');
  });

  it('AC-03 and AC-04: two moves with reasons; a move with no reason is refused', async () => {
    const { project, ms } = await agreed();
    const m = ms[0]!;
    const noReason = await act(project.id, m.id, 'move', pro.token, { to_date: await day(15) });
    expect(noReason.status).toBe(400);
    expect(err(noReason).code).toBe('VALIDATION_FAILED');
    await act(project.id, m.id, 'move', pro.token, {
      to_date: await day(15),
      reason: 'Material delayed by supplier',
    }).expect(200);
    const d = MilestoneDetail.parse(
      (
        await act(project.id, m.id, 'move', pro.token, {
          to_date: await day(33),
          reason: 'Plumber not available',
        }).expect(200)
      ).body,
    );
    expect(d.slip).toEqual({ moves: 2, days: 23 });
    expect(d.planned_date).toBe(m.planned_date);
    expect(d.date_changes.map((c) => c.reason)).toEqual([
      'Material delayed by supplier',
      'Plumber not available',
    ]);
    const rows = await h.db
      .sql`SELECT 1 FROM project_milestone_date_changes WHERE milestone_id = ${m.id}`;
    expect(rows).toHaveLength(2);
    const cards = MessageList.parse(
      (await request(server()).get(`${CONV}/${conv}/messages`).set(bearer(ho.token)).set(DRAWS))
        .body,
    )
      .data.map((x) => x.project_event)
      .filter((c): c is ProjectEventCardPayload => c?.kind === 'milestone_date_moved');
    expect(cards.map((c) => c.to_date)).toContain(await day(33));
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM notifications WHERE user_id = ${ho.userId} AND event_code = 'NTF-95'
         AND entity_id = ${project.id}`;
    expect(n!.n).toBe(2);
  });

  it('AC-05 and AC-11: the homeowner confirms once; a retry writes no second approval', async () => {
    const { project, ms } = await agreed();
    const m = ms[0]!;
    await submitted(project.id, m.id);
    const [sub] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM notifications WHERE user_id = ${ho.userId} AND event_code = 'NTF-93'`;
    expect(sub!.n).toBeGreaterThan(0);
    const body = { wording_version: MILESTONE_CONFIRM_WORDING_VERSION };
    const d = MilestoneDetail.parse(
      (await act(project.id, m.id, 'confirm', ho.token, body).expect(200)).body,
    );
    expect(d.status).toBe('confirmed');
    expect(d.evidence).toHaveLength(1);
    const again = MilestoneDetail.parse(
      (await act(project.id, m.id, 'confirm', ho.token, body).expect(200)).body,
    );
    expect(again.confirmed_at).toBe(d.confirmed_at);
    const approvals = await h.db.sql<{ scope: string; subject_version: number }[]>`
      SELECT scope, subject_version FROM approvals WHERE subject_kind = 'milestone' AND subject_id = ${m.id}`;
    expect(approvals).toEqual([{ scope: 'execution', subject_version: 1 }]);
    const [conf] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM notifications WHERE user_id = ${pro.userId} AND event_code = 'NTF-94'
         AND entity_id = ${project.id}`;
    expect(conf!.n).toBe(1);
    const events = await h.db.sql<{ props: Record<string, unknown> }[]>`
      SELECT props FROM analytics_events WHERE name = 'milestone_confirmed' AND entity_id = ${project.id}`;
    expect(events[0]!.props).toEqual({ project_id: project.id, milestone_id: m.id });
    // A confirmed milestone takes no more photos and no date move.
    const late = await call('post', `/projects/${project.id}/evidence`, ho.token, {
      file_id: await photo(ho.userId),
      milestone_id: m.id,
    });
    expect(err(late).code).toBe('PROJECT_STATE');
    const move = await act(project.id, m.id, 'move', pro.token, {
      to_date: await day(40),
      reason: 'Something changed',
    });
    expect(err(move).code).toBe('PROJECT_STATE');
  });

  it('AC-06: the professional cannot confirm; the homeowner cannot start, submit or move', async () => {
    const { project, ms } = await agreed();
    const m = ms[0]!;
    await submitted(project.id, m.id);
    const res = await act(project.id, m.id, 'confirm', pro.token, {
      wording_version: MILESTONE_CONFIRM_WORDING_VERSION,
    });
    expect(res.status).toBe(403);
    for (const a of ['start', 'submit']) {
      expect((await act(project.id, ms[1]!.id, a, ho.token)).status).toBe(403);
    }
    const [row] = await h.db.sql<{ status: string }[]>`
      SELECT status FROM project_milestones WHERE id = ${m.id}`;
    expect(row!.status).toBe('submitted');
    expect(
      await h.db
        .sql`SELECT 1 FROM approvals WHERE subject_kind = 'milestone' AND subject_id = ${m.id}`,
    ).toHaveLength(0);
  });

  it('a stranger reads NOT_FOUND on every route; wrong states answer PROJECT_STATE', async () => {
    const { project, ms } = await agreed();
    const m = ms[0]!;
    expect((await call('get', `/projects/${project.id}/milestones`, strangerHo.token)).status).toBe(
      404,
    );
    expect(
      (await call('get', `/projects/${project.id}/milestones/${m.id}`, strangerHo.token)).status,
    ).toBe(404);
    const ev = await call('post', `/projects/${project.id}/evidence`, strangerHo.token, {
      file_id: await photo(strangerHo.userId),
      milestone_id: m.id,
    });
    expect(ev.status).toBe(404);
    expect(err(await act(project.id, m.id, 'submit', pro.token)).code).toBe('PROJECT_STATE');
    await act(project.id, m.id, 'start', pro.token).expect(200);
    expect(err(await act(project.id, m.id, 'start', pro.token)).code).toBe('PROJECT_STATE');
    expect(
      err(
        await act(project.id, m.id, 'confirm', ho.token, {
          wording_version: MILESTONE_CONFIRM_WORDING_VERSION,
        }),
      ).code,
    ).toBe('PROJECT_STATE');
  });

  it('AC-07: a photo of another user or with another purpose is refused', async () => {
    const { project, ms } = await agreed();
    const m = ms[0]!;
    for (const file_id of [await photo(ho.userId), await photo(pro.userId, 'site_photo')]) {
      const res = await call('post', `/projects/${project.id}/evidence`, pro.token, {
        file_id,
        milestone_id: m.id,
      });
      expect(res.status).toBe(400);
      expect(err(res).code).toBe('VALIDATION_FAILED');
    }
    const wrongJob = await call('post', `/projects/${project.id}/evidence`, pro.token, {
      file_id: await photo(pro.userId),
      milestone_id: randomUUID(),
    });
    expect(err(wrongJob).code).toBe('VALIDATION_FAILED');
    expect(
      await h.db.sql`SELECT 1 FROM project_evidence WHERE project_id = ${project.id}`,
    ).toHaveLength(0);
  });

  it('AC-08: a second milestone nudge the same day is RATE_LIMITED', async () => {
    const { project, ms } = await agreed();
    const m = ms[0]!;
    const nudge = () =>
      call('post', `/projects/${project.id}/nudge`, pro.token, { milestone_id: m.id });
    expect(err(await nudge()).code).toBe('PROJECT_STATE');
    await submitted(project.id, m.id);
    await nudge().expect(204);
    const second = await nudge();
    expect(second.status).toBe(429);
    expect(err(second).code).toBe('RATE_LIMITED');
  });

  it('a later accepted version keeps planned dates, adds, moves with the change reason, withdraws', async () => {
    const { project, ms } = await agreed();
    const e1 = Estimate.parse(
      (await call('get', `/projects/${project.id}/estimates/1`, pro.token).expect(200)).body,
    );
    const [a, b] = e1.milestones;
    await call(
      'put',
      `/projects/${project.id}/estimates/draft`,
      pro.token,
      draft([
        { milestone_key: a!.milestone_key, title: a!.title, planned_date: await day(12) },
        {
          milestone_key: b!.milestone_key,
          title: 'Shutters and handles',
          planned_date: b!.planned_date,
        },
        { title: 'Painting', planned_date: await day(40) },
      ]),
    ).expect(200);
    const v2 = Estimate.parse(
      (
        await call('post', `/projects/${project.id}/estimates/draft/send`, pro.token, {
          change_reason: 'Painting added at your request',
        }).expect(200)
      ).body,
    );
    await call('post', `/projects/${project.id}/estimates/2/accept`, ho.token, {
      version: 2,
      total_paise: v2.total_paise,
    }).expect(200);
    const after = MilestoneList.parse(
      (await call('get', `/projects/${project.id}/milestones`, pro.token).expect(200)).body,
    ).data;
    const live = after.filter((m) => m.status !== 'withdrawn');
    expect(live.map((m) => m.title)).toEqual([
      'Carcass installed',
      'Shutters and handles',
      'Painting',
    ]);
    expect(live[0]!.planned_date).toBe(ms[0]!.planned_date);
    expect(live[0]!.due_date).toBe(await day(12));
    expect(live[0]!.slip).toEqual({ moves: 1, days: 2 });
    const gone = after.find((m) => m.status === 'withdrawn');
    expect(gone?.title).toBe('Handover');
    const [c] = await h.db.sql<{ reason: string }[]>`
      SELECT reason FROM project_milestone_date_changes WHERE milestone_id = ${live[0]!.id}`;
    expect(c!.reason).toBe('Painting added at your request');
  });

  it('switch off: every milestone route answers NOT_FOUND', async () => {
    const { project, ms } = await agreed();
    await setting('features.project_record', { enabled: false });
    try {
      expect((await call('get', `/projects/${project.id}/milestones`, ho.token)).status).toBe(404);
      expect((await act(project.id, ms[0]!.id, 'start', pro.token)).status).toBe(404);
    } finally {
      await setting('features.project_record', { enabled: true });
    }
  });
});

describe('change versions after a date move', () => {
  it('a new draft carries the moved date; a past agreed date does not block a change', async () => {
    const { project, ms } = await agreed();
    await act(project.id, ms[1]!.id, 'move', pro.token, {
      to_date: await day(25),
      reason: 'Material delayed by supplier',
    }).expect(200);
    // The first stage's date has passed by the time of the change.
    await h.db.sql`UPDATE project_milestones SET due_date = ${await day(-3)}
                    WHERE id = ${ms[0]!.id}`;
    const d = Estimate.parse(
      (
        await call(
          'put',
          `/projects/${project.id}/estimates/draft`,
          pro.token,
          draft(undefined, 60_000),
        ).expect(200)
      ).body,
    );
    expect(d.milestones.map((m) => m.planned_date)).toEqual([
      await day(-3),
      await day(25),
      await day(30),
    ]);
    // A phone that sends the dates of the accepted version does not undo the move.
    const e1 = Estimate.parse(
      (await call('get', `/projects/${project.id}/estimates/1`, pro.token).expect(200)).body,
    );
    await call(
      'put',
      `/projects/${project.id}/estimates/draft`,
      pro.token,
      draft(
        e1.milestones.map((m) => ({
          milestone_key: m.milestone_key,
          title: m.title,
          planned_date: m.planned_date,
          agreed_amount_paise: m.agreed_amount_paise,
        })),
        60_000,
      ),
    ).expect(200);
    const sent = Estimate.parse(
      (
        await call('post', `/projects/${project.id}/estimates/draft/send`, pro.token, {
          change_reason: 'Higher grade cabinets',
        }).expect(200)
      ).body,
    );
    await call('post', `/projects/${project.id}/estimates/2/accept`, ho.token, {
      version: 2,
      total_paise: sent.total_paise,
    }).expect(200);
    const after = MilestoneList.parse(
      (await call('get', `/projects/${project.id}/milestones`, pro.token).expect(200)).body,
    ).data;
    expect(after[1]!.due_date).toBe(await day(25));
    expect(after[1]!.slip.moves).toBe(1);
  });
});

describe('MVP-T16: the homeowner confirms a milestone from the web session', () => {
  it('confirms with the cookie and the CSRF header; a stranger is refused; the phone sees it', async () => {
    await setWebSignin(h, true);
    const { project, ms } = await agreed();
    const m = ms[0]!;
    await submitted(project.id, m.id);
    const body = { wording_version: MILESTONE_CONFIRM_WORDING_VERSION };
    const path = `/api/v1/projects/${project.id}/milestones/${m.id}/confirm`;
    const stranger = await webOf(strangerHo);
    expect(err(await webWrite(h, stranger, 'post', path).send(body).expect(404)).code).toBe(
      'NOT_FOUND',
    );
    const web = await webOf(ho);
    await request(server())
      .post(path)
      .set('Cookie', web.cookie)
      .set('Origin', WEB_ORIGIN)
      .send(body)
      .expect(403);
    const d = MilestoneDetail.parse(
      (await webWrite(h, web, 'post', path).send(body).expect(200)).body,
    );
    expect(d.status).toBe('confirmed');
    const phone = MilestoneDetail.parse(
      (await call('get', `/projects/${project.id}/milestones/${m.id}`, ho.token).expect(200)).body,
    );
    expect(phone.status).toBe('confirmed');
    await setWebSignin(h, false);
  });
});

describe('QA-05: who looks after a milestone', () => {
  const READS = { [HEADER.clientFeatures]: CLIENT_FEATURE.milestoneOwner };
  const listed = async (pid: string, token: string) =>
    MilestoneList.parse(
      (await call('get', `/projects/${pid}/milestones`, token).set(READS).expect(200)).body,
    ).data;
  const set = (pid: string, mid: string, token: string, owner: string | null) =>
    call('put', `/projects/${pid}/milestones/${mid}/owner`, token).set(READS).send({ owner });
  const choices = async (pid: string, token: string) =>
    MilestoneOwnerChoices.parse(
      (await call('get', `/projects/${pid}/milestone-owners`, token).expect(200)).body,
    ).data;

  /** An agreed job on the homeowner's own project, with one more person on that project. */
  async function shared() {
    const made = await agreed();
    const [home] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name) VALUES (${ho.userId}, 'TEST Our flat')
      RETURNING id`;
    await h.db.sql`UPDATE projects SET home_project_id = ${home!.id} WHERE id = ${made.project.id}`;
    const join = async (userId: string) => {
      const [row] = await h.db.sql<{ id: string }[]>`
        INSERT INTO project_members (project_id, user_id, role, status, invited_by)
        VALUES (${home!.id}, ${userId}, 'viewer', 'active', ${ho.userId}) RETURNING id`;
      return row!.id;
    };
    return {
      pid: made.project.id,
      mid: made.ms[0]!.id,
      join,
      member: await join(strangerHo.userId),
    };
  }

  it('is absent for a client that did not ask, so installed builds still parse a milestone', async () => {
    const { project, ms } = await agreed();
    await set(project.id, ms[0]!.id, ho.token, 'professional').expect(200);
    const [plain] = (await call('get', `/projects/${project.id}/milestones`, ho.token).expect(200))
      .body.data as object[];
    expect(Object.keys(plain!)).not.toContain('owner');
    const one = await call('get', `/projects/${project.id}/milestones/${ms[0]!.id}`, ho.token);
    expect(Object.keys(one.body as object)).not.toContain('owner');
    const [asked, other] = await listed(project.id, ho.token);
    expect(asked!.owner).toEqual({ ref: 'professional', name: 'Ankit Sharma' });
    expect(other!.owner).toBeNull();
  });

  it('stays when an older client starts, moves and submits the milestone', async () => {
    const { project, ms } = await agreed();
    const mid = ms[0]!.id;
    await set(project.id, mid, pro.token, 'homeowner').expect(200);
    await submitted(project.id, mid);
    expect((await listed(project.id, pro.token))[0]!.owner!.ref).toBe('homeowner');
    await act(project.id, mid, 'confirm', ho.token, {
      wording_version: MILESTONE_CONFIRM_WORDING_VERSION,
    }).expect(200);
    // Confirmed: still shown, no longer changed.
    expect((await listed(project.id, pro.token))[0]!.owner!.ref).toBe('homeowner');
    expect(err(await set(project.id, mid, ho.token, null).expect(409)).code).toBe('PROJECT_STATE');
  });

  it('names a member of the project, and nobody once that person has left', async () => {
    const { pid, mid, member } = await shared();
    expect((await choices(pid, ho.token)).map((c) => c.ref)).toEqual([
      'homeowner',
      'professional',
      member,
    ]);
    const d = MilestoneDetail.parse((await set(pid, mid, ho.token, member).expect(200)).body);
    expect(d.owner).toEqual({ ref: member, name: 'Sanjana' });
    await h.db.sql`UPDATE project_members SET status = 'left' WHERE id = ${member}`;
    expect((await listed(pid, ho.token))[0]!.owner).toBeNull();
    expect((await choices(pid, ho.token)).map((c) => c.ref)).toEqual(['homeowner', 'professional']);
    expect((await set(pid, mid, ho.token, member).expect(400)).text).toContain('not_on_project');
  });

  it('does not tell a professional outside the home project who is on it', async () => {
    const { pid, mid, member, join } = await shared();
    await set(pid, mid, ho.token, member).expect(200);
    expect((await listed(pid, pro.token))[0]!.owner).toEqual({ ref: null, name: null });
    expect((await choices(pid, pro.token)).map((c) => c.ref)).toEqual([
      'homeowner',
      'professional',
    ]);
    expect((await set(pid, mid, pro.token, member).expect(400)).text).toContain('not_on_project');
    await join(pro.userId);
    expect((await listed(pid, pro.token))[0]!.owner).toEqual({ ref: member, name: 'Sanjana' });
    expect((await choices(pid, pro.token)).map((c) => c.ref)).toContain(member);
  });

  it('refuses a member who is not on the job, and a person who is on another project', async () => {
    const { pid, mid, member } = await shared();
    for (const res of [
      await set(pid, mid, strangerHo.token, 'homeowner'),
      await call('get', `/projects/${pid}/milestone-owners`, strangerHo.token),
    ]) {
      expect(res.status).toBe(404);
    }
    const [elsewhere] = await h.db.sql<{ id: string }[]>`
      INSERT INTO home_projects (owner_user_id, name) VALUES (${ho.userId}, 'TEST Another')
      RETURNING id`;
    await h.db.sql`UPDATE project_members SET project_id = ${elsewhere!.id} WHERE id = ${member}`;
    await set(pid, mid, ho.token, member).expect(400);
    await set(pid, mid, ho.token, 'somebody').expect(400);
  });

  it('a closed job keeps its owner, takes no other, and lets a member be deleted', async () => {
    const { pid, mid, member } = await shared();
    await set(pid, mid, ho.token, member).expect(200);
    await h.db.sql`UPDATE projects SET status = 'closed', closed_at = now() WHERE id = ${pid}`;
    await set(pid, mid, ho.token, null).expect(409);
    await expect(
      h.db.sql`UPDATE project_milestones SET owner_side = 'homeowner', owner_member_id = NULL
                WHERE id = ${mid}`,
    ).rejects.toThrow(/the job is closed/);
    expect((await listed(pid, ho.token))[0]!.owner!.ref).toBe(member);
    await h.db.sql`DELETE FROM project_members WHERE id = ${member}`;
    expect((await listed(pid, ho.token))[0]!.owner).toBeNull();
  });

  it('is chosen from the web session with the CSRF header', async () => {
    await setWebSignin(h, true);
    const { project, ms } = await agreed();
    const web = await webOf(ho);
    const path = `/api/v1/projects/${project.id}/milestones/${ms[0]!.id}/owner`;
    await request(server())
      .put(path)
      .set('Cookie', web.cookie)
      .set('Origin', WEB_ORIGIN)
      .send({ owner: 'homeowner' })
      .expect(403);
    const res = await webWrite(h, web, 'put', path).set(READS).send({ owner: 'homeowner' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(MilestoneDetail.parse(res.body).owner!.ref).toBe('homeowner');
    await setWebSignin(h, false);
  });
});
