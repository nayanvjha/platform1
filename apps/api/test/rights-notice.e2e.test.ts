import { randomUUID } from 'node:crypto';
import {
  CounterNoticeSent,
  ErrorEnvelope,
  MemberRightsCaseList,
  RightsNoticeReceived,
} from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';
import { conversationKit } from './conversations';
import { bearer } from './member';

/**
 * PT-10 part 2 (FR-5, FR-6, FR-10, section 11, AC-8): rights notices from the public and the
 * publisher's counter-notice, behind `mvx_rights_notice`.
 */

const NOTICES = '/api/v1/public/rights-notices';
const counter = (id: string) => `/api/v1/me/removals/${id}/counter-notice`;

let h: Harness;
let k: ReturnType<typeof conversationKit>;
type Member = { token: string; userId: string };
let pro: Member & { proId: string };
let asha: Member;

const overrides = (o: Record<string, boolean>) => h.db.sql`
  INSERT INTO settings (key, value) VALUES ('features.flags', ${JSON.stringify({ overrides: o })}::jsonb)
  ON CONFLICT (key) DO UPDATE SET value = excluded.value`;

const notice = (content_ref: string, extra: object = {}) => ({
  name: 'Kiran Rao',
  email: 'kiran@example.com',
  work: 'My photograph of a teak bedroom, taken in 2025.',
  content_ref,
  statement: true,
  signature: 'Kiran Rao',
  ...extra,
});

const send = (body: object) => request(k.server()).post(NOTICES).send(body);

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  k = conversationKit(h, '9887');
  await h.valkey.flushdb();
  pro = await k.kit.professional('Meera Shah');
  await h.db.sql`UPDATE professionals SET verification_status = 'verified', verified_at = now()
                 WHERE id = ${pro.proId}`;
  asha = await k.homeowner('Asha Verma', 'homeowner');
  // AC-8: the clocks come from settings; odd values prove nothing is hardcoded.
  await h.db.sql`UPDATE settings SET value = '7'::jsonb WHERE key = 'moderation.rights_ack_hours'`;
  await h.db
    .sql`UPDATE settings SET value = '53'::jsonb WHERE key = 'moderation.rights_resolve_hours'`;
});

beforeEach(async () => {
  await h.valkey.flushdb();
});

afterAll(async () => {
  await h?.close();
});

async function publishedProject(title: string) {
  await h.valkey.flushdb();
  const p = await k.kit.published(pro.token, 1, title);
  await h.valkey.flushdb();
  return p;
}

const casesFor = (id: string) => h.db.sql<
  {
    id: string;
    kind: string;
    staff_id: string | null;
    claimant_email: string | null;
    received_at: Date | string;
    due_at: Date | string;
    acknowledge_due_at: Date | string;
  }[]
>`SELECT id, kind, staff_id, claimant_email, received_at, due_at, acknowledge_due_at
    FROM removal_requests WHERE target_id = ${id}`;

describe('rights notices from the public (PT-10 part 2)', () => {
  it('answers 404 and stores nothing while mvx_rights_notice is off', async () => {
    await overrides({ mvx_rights_notice: false });
    const project = await publishedProject('Study in oak');
    await send(notice(`https://tatva.example/pro/projects/${project.id}`)).expect(404);
    expect(await casesFor(project.id)).toHaveLength(0);
  });

  it('opens a rights-holder case with clocks from settings and holds nothing on arrival', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Bedroom in teak');
    const res = await send(notice(`https://tatva.example/pro/projects/${project.id}`)).expect(202);
    expect(RightsNoticeReceived.parse(res.body).message).toBe('We have received your notice.');
    const [c] = await casesFor(project.id);
    expect(c).toMatchObject({
      kind: 'rights_holder',
      staff_id: null,
      claimant_email: 'kiran@example.com',
    });
    // The driver answers a timestamptz as text here.
    const hours = (a: Date | string, b: Date | string) =>
      (new Date(a).getTime() - new Date(b).getTime()) / 3_600_000;
    expect(hours(c!.due_at, c!.received_at)).toBe(53);
    expect(hours(c!.acknowledge_due_at, c!.received_at)).toBe(7);
    const [stored] = await h.db.sql<
      { ip_hash: string; ack_state: string; removal_request_id: string }[]
    >`
      SELECT ip_hash, ack_state, removal_request_id FROM rights_notices_public
       WHERE removal_request_id = ${c!.id}`;
    expect(stored!.ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(stored!.ack_state).toBe('queued');
    // P9: a form with no sign-in never takes content down by itself.
    const [p] = await h.db.sql<{ status: string; moderation_hidden_at: Date | null }[]>`
      SELECT status, moderation_hidden_at FROM portfolio_projects WHERE id = ${project.id}`;
    expect(p).toMatchObject({ status: 'published', moderation_hidden_at: null });
    // No personal values in the audit row.
    const [audit] = await h.db.sql<{ after: unknown }[]>`
      SELECT after FROM audit_log WHERE action = 'rights_notice.receive' ORDER BY created_at DESC LIMIT 1`;
    expect(JSON.stringify(audit!.after)).not.toContain('kiran');
  });

  it('answers the same for unknown content, a repeat notice and a filled honeypot', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Kitchen in walnut');
    const link = `https://tatva.example/pro/projects/${project.id}`;
    const first = await send(notice(link)).expect(202);
    const repeat = await send(notice(link, { name: 'Other Sender' })).expect(202);
    const unknown = await send(notice(`https://tatva.example/ideas/${randomUUID()}`)).expect(202);
    const noId = await send(notice('the blue sofa photo on your site')).expect(202);
    const bot = await send(notice(link, { website_url: 'http://spam.example' })).expect(202);
    for (const r of [repeat, unknown, noId, bot]) expect(r.body).toEqual(first.body);
    // The repeat joins the open case; the bot stored nothing.
    const cases = await casesFor(project.id);
    expect(cases).toHaveLength(1);
    const [n] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM rights_notices_public WHERE removal_request_id = ${cases[0]!.id}`;
    expect(n!.n).toBe(2);
    const [orphans] = await h.db.sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM rights_notices_public WHERE removal_request_id IS NULL`;
    expect(orphans!.n).toBeGreaterThanOrEqual(2);
  });

  it('refuses a notice without the signed statement', async () => {
    await overrides({ mvx_rights_notice: true });
    const res = await send(notice(randomUUID(), { statement: false })).expect(400);
    expect(ErrorEnvelope.parse(res.body).error.code).toBe('VALIDATION_FAILED');
  });

  it('allows 5 notices an hour from one IP, then 429', async () => {
    await overrides({ mvx_rights_notice: true });
    for (let i = 0; i < 5; i += 1) await send(notice(randomUUID())).expect(202);
    await send(notice(randomUUID())).expect(429);
  });

  // No email is sent yet (D-RM-10): the queued row is the acknowledgement.
  it('each of 5 notices has a queued acknowledgement within 60 s (PT-10 AC-4)', async () => {
    await overrides({ mvx_rights_notice: true });
    for (let i = 1; i <= 5; i += 1) {
      const [asked] = await h.db.sql<{ at: string }[]>`SELECT clock_timestamp()::text AS at`;
      await send(notice(randomUUID(), { name: `Ack Sender ${i}` })).expect(202);
      const rows = await h.db.sql<{ ack_state: string; seconds: number }[]>`
        SELECT ack_state,
               extract(epoch FROM created_at - ${asked!.at}::timestamptz)::float8 AS seconds
          FROM rights_notices_public WHERE claimant_name = ${`Ack Sender ${i}`}`;
      expect(rows, `notice ${i}`).toHaveLength(1);
      expect(rows[0]!.ack_state, `notice ${i}`).toBe('queued');
      expect(rows[0]!.seconds, `notice ${i}`).toBeGreaterThanOrEqual(0);
      expect(rows[0]!.seconds, `notice ${i}`).toBeLessThan(60);
    }
  });
});

describe('counter-notice (PT-10 part 2)', () => {
  it('lets only the publisher answer, once, and returns the case to staff', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Hall in stone');
    await send(notice(`https://tatva.example/pro/projects/${project.id}`)).expect(202);
    const [c] = await casesFor(project.id);
    const body = { text: 'I took this photograph myself at my client site.', statement: true };
    // Someone else's case answers as an unknown one.
    await request(k.server()).post(counter(c!.id)).set(bearer(asha.token)).send(body).expect(404);
    await request(k.server())
      .post(counter(randomUUID()))
      .set(bearer(pro.token))
      .send(body)
      .expect(404);
    const ok = await request(k.server())
      .post(counter(c!.id))
      .set(bearer(pro.token))
      .send(body)
      .expect(200);
    expect(CounterNoticeSent.parse(ok.body)).toMatchObject({
      removal_id: c!.id,
      status: 'with_staff',
    });
    const again = await request(k.server())
      .post(counter(c!.id))
      .set(bearer(pro.token))
      .send(body)
      .expect(409);
    expect(ErrorEnvelope.parse(again.body).error.code).toBe('COUNTER_NOTICE_EXISTS');
  });

  it('answers 404 while the switch is off', async () => {
    await overrides({ mvx_rights_notice: false });
    await request(k.server())
      .post(counter(randomUUID()))
      .set(bearer(pro.token))
      .send({ text: 'Mine.', statement: true })
      .expect(404);
  });
});

describe('the open cases a member can answer (PT-10 FR-6)', () => {
  const read = async (who: Member) => {
    const res = await request(k.server())
      .get('/api/v1/me/rights-cases')
      .set(bearer(who.token))
      .expect(200);
    return { text: res.text, data: MemberRightsCaseList.parse(res.body).data };
  };

  it('lists the case to its owner only, with nothing about who complained', async () => {
    await overrides({ mvx_rights_notice: true });
    const project = await publishedProject('Veranda in brick');
    const canary = {
      name: 'Canary Claimant',
      email: 'canary-claimant@example.com',
      work: 'Canary words about a picture',
      signature: 'Canary Signature',
    };
    await send(notice(`https://tatva.example/pro/projects/${project.id}`, canary)).expect(202);
    const [c] = await casesFor(project.id);
    const mine = await read(pro);
    const entry = mine.data.find((x) => x.id === c!.id);
    expect(entry).toEqual({
      id: c!.id,
      content: 'project',
      title: 'Veranda in brick',
      received_at: new Date(c!.received_at).toISOString(),
      answered_at: null,
    });
    // Nor its reference, its deadline or its staff side.
    expect(mine.text).not.toMatch(/canary|public notice|due|claimant|staff/i);
    expect((await read(asha)).data).toEqual([]);
    await request(k.server()).get('/api/v1/me/rights-cases').expect(401);
  });

  it('shows the answer once sent, after those still waiting, and drops a decided or other case', async () => {
    await overrides({ mvx_rights_notice: true });
    const answered = await publishedProject('Porch in cane');
    const waiting = await publishedProject('Attic in pine');
    const decided = await publishedProject('Study in ash');
    const other = await publishedProject('Den in cork');
    for (const p of [waiting, answered, decided])
      await send(notice(`https://tatva.example/pro/projects/${p.id}`)).expect(202);
    // The member's own withdrawal is not a complaint.
    await h.db
      .sql`INSERT INTO removal_requests (target_kind, target_id, kind, reference, received_at, due_at)
                   VALUES ('portfolio_project', ${other.id}, 'owner_withdrawal', 'x', now(), now() + interval '1 day')`;
    const idOf = async (id: string) => (await casesFor(id))[0]!.id;
    const a = await idOf(answered.id);
    const d = await idOf(decided.id);
    await request(k.server())
      .post(counter(a))
      .set(bearer(pro.token))
      .send({ text: 'I took it.', statement: true })
      .expect(200);
    await h.db
      .sql`UPDATE removal_requests SET status = 'resolved', resolution = 'rejected_with_reason', resolution_note = 'TEST', resolved_at = now(), acknowledged_at = now()
                    WHERE id = ${d}`;
    const { data } = await read(pro);
    const ids = data.map((x) => x.id);
    expect(ids).not.toContain(d);
    expect(ids).not.toContain(await idOf(other.id));
    expect(ids.indexOf(await idOf(waiting.id))).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf(a)).toBeGreaterThan(ids.indexOf(await idOf(waiting.id)));
    expect(data.find((x) => x.id === a)!.answered_at).not.toBeNull();
    // Every case still open to an answer takes one.
    const open = data.find((x) => x.answered_at === null)!;
    await request(k.server())
      .post(counter(open.id))
      .set(bearer(pro.token))
      .send({ text: 'Mine too.', statement: true })
      .expect(200);
  });

  it('answers 404 while the switch is off', async () => {
    await overrides({ mvx_rights_notice: false });
    await request(k.server()).get('/api/v1/me/rights-cases').set(bearer(pro.token)).expect(404);
  });
});
