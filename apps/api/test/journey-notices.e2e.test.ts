import { randomUUID } from 'node:crypto';
import { HEADER } from '@tatva/contracts';
import { MEMBER_SEEN_TTL_S, memberSeenKey, MILESTONE_CONFIRM_WORDING_VERSION } from '@tatva/core';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';

/**
 * INT-08 section 14 on the real AppModule: one job from the enquiry to a confirmed stage, and the
 * notice each step gives the other person. Every name is a test fixture.
 */
let h: Harness;
let k: ReturnType<typeof conversationKit>;
let pro: Awaited<ReturnType<ReturnType<typeof conversationKit>['verifiedPro']>>;
let owner: { token: string; userId: string };
let proUserId: string;
const as = (token: string) => {
  const start = (r: request.Test) => r.set(HEADER.messageKinds, 'project_event').set(bearer(token));
  const s = () => request(h.app.getHttpServer());
  return {
    get: (p: string) => start(s().get(`/api/v1${p}`)),
    put: (p: string, b: object) => start(s().put(`/api/v1${p}`)).send(b),
    post: (p: string, b: object = {}) => start(s().post(`/api/v1${p}`)).send(b),
  };
};
const later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
  k = conversationKit(h, '9886');
  for (const f of ['project_record', 'quotation_studio', 'mvx_job_start', 'mvx_journey_notices'])
    await h.db
      .sql`UPDATE settings SET value = ${JSON.stringify({ enabled: true })}::jsonb WHERE key = ${`features.${f}`}`;
  pro = await k.verifiedPro('Meera Shah');
  owner = await k.homeowner('Asha Rao', 'homeowner');
  const [p] = await h.db.sql<
    { id: string }[]
  >`SELECT user_id AS id FROM professionals WHERE id = ${pro.proId}`;
  proUserId = p!.id;
  for (const [i, u] of [owner.userId, proUserId].entries())
    await h.db
      .sql`INSERT INTO devices (user_id, installation_id, platform, push_token, os_permission, app_version)
      VALUES (${u}, ${`fixture-phone-${i}`}, 'android', ${`ExpoPushToken[fixture${i}]`}, 'granted', '1.0.0')`;
  await as(pro.token)
    .put('/pro/quote-profile', {
      business_name: 'Shah Interiors',
      address: 'Fixture street',
      state_code: null,
      gstin: '06ABCDE1234F1Z5',
      phone: null,
      email: null,
      logo_file_id: null,
      number_prefix: 'QT',
      default_terms: '',
      payment_instructions: '',
    })
    .expect(200);
});
afterAll(async () => {
  await h?.close();
});

type Notice = {
  code: string;
  to: string;
  title: string;
  body: string;
  link: string;
  pushes: number;
  /** What the phone shows on its lock screen. */
  alert: string;
};

/** Every journey notice so far, oldest first. The professional's verification notices are not one. */
const notices = async () =>
  (
    await h.db.sql<Notice[]>`
      SELECT event_code AS code, title, coalesce(body, '') AS body, deep_link AS link,
             CASE user_id WHEN ${owner.userId}::uuid THEN 'homeowner'
                          WHEN ${proUserId}::uuid THEN 'professional' ELSE 'someone else' END AS to,
             (SELECT count(*)::int FROM notification_deliveries d
               WHERE d.notification_id = n.id AND d.channel = 'push') AS pushes,
             (SELECT coalesce(string_agg(d.push_title || ' ' || coalesce(d.push_body, ''), ' '), '')
                FROM notification_deliveries d WHERE d.notification_id = n.id) AS alert
        FROM notifications n WHERE event_group <> 'verification' ORDER BY created_at, event_code DESC, id`
  ).map((r) => ({ ...r }));

const line = (rate_paise: number) => ({
  room: 'Kitchen',
  kind: 'item',
  label: 'Cabinets',
  unit: 'nos',
  rate_paise,
  spec: null,
  source: null,
  description: null,
  pricing_method: 'unit',
  quantity: 1,
  length: null,
  width: null,
  discount: null,
  tax_treatment: 'taxable',
  tax_rate_percent: 0,
});
const estimate = {
  lines: [line(5_000_00)],
  payment_terms: '',
  gst_mode: 'exclusive',
  place_of_supply_state_code: '06',
  document_discount: null,
  round_to_rupee: false,
  valid_until: null,
  milestones: [
    { title: 'Carcass', planned_date: later(30), amount: { basis: 'percent', percent: 50 } },
    { title: 'Shutters', planned_date: later(60), amount: { basis: 'percent', percent: 50 } },
  ],
};

describe('the notices of one job (INT-08)', () => {
  let chat: string;
  let id: string;
  let stages: string[];
  const accept = () =>
    as(owner.token).post(`/projects/${id}/estimates/1/accept`, {
      version: 1,
      total_paise: 5_000_00,
    });
  const submit = (mid: string) =>
    as(pro.token).post(`/projects/${id}/milestones/${mid}/submit`, {});
  const confirm = (mid: string) =>
    as(owner.token).post(`/projects/${id}/milestones/${mid}/confirm`, {
      wording_version: MILESTONE_CONFIRM_WORDING_VERSION,
    });

  it('each step tells the other person once, and opens the right place', async () => {
    chat = (await k.enquire(owner.token, pro.proId)).conversation.id;
    await as(pro.token)
      .post(`/conversations/${chat}/messages`, { body: 'Hello.', client_msg_id: randomUUID() })
      .expect(201);
    const made = await as(pro.token)
      .post(`/conversations/${chat}/projects`, { title: 'Kitchen' })
      .expect(201);
    id = (made.body as { id: string }).id;
    await as(pro.token).put(`/projects/${id}/estimates/draft/priced`, estimate).expect(200);
    await as(pro.token).post(`/projects/${id}/estimates/draft/send`).expect(200);
    await as(owner.token).get(`/projects/${id}/estimates/1/document`).expect(200);
    await accept().expect(200);
    stages = (
      await h.db.sql<{ id: string }[]>`
        SELECT id FROM project_milestones WHERE project_id = ${id} ORDER BY seq`
    ).map((m) => m.id);
    await as(pro.token).post(`/projects/${id}/milestones/${stages[0]}/start`).expect(200);
    await submit(stages[0]!).expect(200);
    await confirm(stages[0]!).expect(200);

    const got = await notices();
    const job = `/record/${id}`;
    const stage = `${job}/milestones/${stages[0]}`;
    expect(got.map((n) => [n.code, n.to, n.title, n.link, n.pushes])).toEqual([
      ['NTF-16', 'professional', 'New enquiry from Asha.', `/messages/${chat}`, 1],
      ['NTF-17', 'homeowner', 'Meera Shah sent you a message.', `/messages/${chat}`, 1],
      ['NTF-71', 'homeowner', 'Meera Shah proposed a project: Kitchen', job, 1],
      // Opening an estimate is worth knowing, not worth a push.
      ['NTF-26', 'professional', 'Asha Rao opened the quote for Kitchen', job, 0],
      ['NTF-73', 'professional', 'Asha Rao accepted the quote for Kitchen', job, 1],
      // The homeowner started it, so theirs is a record in the app, not a push.
      ['NTF-56', 'homeowner', 'Kitchen has started', job, 0],
      ['NTF-93', 'homeowner', 'Meera Shah submitted Carcass for confirmation', stage, 1],
      ['NTF-94', 'professional', 'Asha Rao confirmed Carcass', stage, 1],
    ]);
  });

  it('20 repeats of the same taps add no notice (AC-2)', async () => {
    const before = await notices();
    for (let i = 0; i < 5; i += 1)
      await Promise.all([
        as(owner.token).get(`/projects/${id}/estimates/1/document`),
        accept(),
        submit(stages[0]!),
        confirm(stages[0]!),
      ]);
    expect(await notices()).toEqual(before);
  });

  it('no notice carries an amount, a phone number or an email address (AC-5)', async () => {
    for (const n of await notices())
      expect(`${n.title} ${n.body} ${n.alert}`).not.toMatch(/₹|\bRs\b|\d{4,}|@/);
  });

  it("keeps the time of a member's last request, which the Tatva AI ready notice reads (FR-5)", async () => {
    await h.valkey.del(memberSeenKey(owner.userId));
    const from = Date.now();
    await as(owner.token).get('/me').expect(200);
    // Written beside the request, never waited for, so it may land just after the answer.
    await expect
      .poll(async () => Number(await h.valkey.get(memberSeenKey(owner.userId))))
      .toBeGreaterThanOrEqual(from);
    const left = await h.valkey.ttl(memberSeenKey(owner.userId));
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(MEMBER_SEEN_TTL_S);
  });

  it('with message alerts turned off the notice still arrives in the app, without a push', async () => {
    await as(owner.token)
      .put('/me/notification-preferences', { groups: [{ group: 'messages', enabled: false }] })
      .expect(200);
    await as(pro.token).post(`/projects/${id}/milestones/${stages[1]}/start`).expect(200);
    await submit(stages[1]!).expect(200);
    expect((await notices()).at(-1)).toMatchObject({
      code: 'NTF-93',
      to: 'homeowner',
      title: 'Meera Shah submitted Shutters for confirmation',
      pushes: 0,
    });
  });
});
